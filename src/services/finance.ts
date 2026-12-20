import { LocalRepository, toLocalRecord } from '../db/localRepository'
import type { EntityEnvelope } from '../types/domain'

function validateExpenseInput(input: Omit<Extract<EntityEnvelope, { type: 'Expense' }>, 'type' | 'id' | 'updatedAt'>) {
  const parsedDate = Date.parse(`${input.businessDate}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.businessDate) || !Number.isFinite(parsedDate)
    || new Date(parsedDate).toISOString().slice(0, 10) !== input.businessDate) {
    throw new Error('Enter a valid expense date')
  }
  if (!input.category.trim()) throw new Error('Enter an expense category')
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) throw new Error('Enter an amount greater than zero')
  if (input.chargeType === 'partner' && (!input.partnerId || !input.reason.trim())) throw new Error('Partner charges require a partner and reason')
}

export class FinancialService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }

  async partnerBalances(fairId?: string): Promise<Record<string, number>> {
    const entries = await this.repository.getAll('PartnerLedgerEntry') as Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[]
    const balances: Record<string, number> = {}
    for (const entry of entries) {
      if (fairId && entry.fairId !== fairId) continue
      balances[entry.partnerId] = (balances[entry.partnerId] ?? 0) + entry.signedAmountPaise
    }
    return balances
  }

  async salesSummary(fairId?: string) {
    const bills = await this.repository.getAll('SalesBill') as Extract<EntityEnvelope, { type: 'SalesBill' }>[]
    const lines = await this.repository.getAll('SalesLine') as Extract<EntityEnvelope, { type: 'SalesLine' }>[]
    const posted = bills.filter((bill) => bill.status === 'posted' && (!fairId || bill.fairId === fairId))
    const grossMrpPaise = posted.reduce((sum, bill) => sum + bill.grossMrpPaise, 0)
    const netSalePaise = posted.reduce((sum, bill) => sum + bill.netSalePaise, 0)
    const partnerEarningsPaise = lines
      .filter((line) => posted.some((bill) => bill.id === line.billId))
      .reduce((sum, line) => sum + line.partnerEarningsPaise, 0)
    const discountShortfallPaise = lines
      .filter((line) => posted.some((bill) => bill.id === line.billId))
      .reduce((sum, line) => sum + line.discountShortfallPaise, 0)
    const expenses = await this.repository.getAll('Expense') as Extract<EntityEnvelope, { type: 'Expense' }>[]
    const overheadPaise = expenses
      .filter((expense) => expense.chargeType === 'overhead' && (!fairId || expense.fairId === fairId))
      .reduce((sum, expense) => sum + expense.amountPaise, 0)
    return {
      billCount: posted.length,
      grossMrpPaise,
      netSalePaise,
      partnerEarningsPaise,
      storeRetainedPaise: netSalePaise - partnerEarningsPaise,
      discountShortfallPaise,
      overheadPaise,
      operatingResultPaise: netSalePaise - partnerEarningsPaise - overheadPaise,
    }
  }
}

export class ExpenseService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }
  async create(input: Omit<Extract<EntityEnvelope, { type: 'Expense' }>, 'type' | 'id' | 'updatedAt'>) {
    validateExpenseInput(input)
    const expense: Extract<EntityEnvelope, { type: 'Expense' }> = {
      type: 'Expense', id: crypto.randomUUID(), updatedAt: new Date().toISOString(), ...input,
    }
    await this.repository.put(expense, expense.id)
    if (expense.chargeType === 'partner' && expense.partnerId) {
      const ledger: Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }> = {
        type: 'PartnerLedgerEntry', id: crypto.randomUUID(), fairId: expense.fairId,
        partnerId: expense.partnerId, transactionType: 'partner-charge',
        signedAmountPaise: -expense.amountPaise, sourceType: 'Expense', sourceId: expense.id,
        businessDate: expense.businessDate, updatedAt: expense.updatedAt,
      }
      await this.repository.put(ledger, ledger.id)
    }
    return expense
  }

  async update(expenseId: string, input: Omit<Extract<EntityEnvelope, { type: 'Expense' }>, 'type' | 'id' | 'updatedAt'>, correctionReason: string) {
    if (!correctionReason.trim()) throw new Error('A reason for editing the expense is required')
    validateExpenseInput(input)
    const [expenses, ledgerEntries] = await Promise.all([
      this.repository.getAll('Expense') as Promise<Extract<EntityEnvelope, { type: 'Expense' }>[]>,
      this.repository.getAll('PartnerLedgerEntry') as Promise<Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[]>,
    ])
    const expense = expenses.find((item) => item.id === expenseId)
    if (!expense) throw new Error('Expense not found')
    const relatedEntries = ledgerEntries.filter((entry) => entry.sourceType === 'Expense' && entry.sourceId === expense.id)
    const now = new Date().toISOString()
    const updatedExpense: Extract<EntityEnvelope, { type: 'Expense' }> = {
      ...expense, ...input, partnerId: input.chargeType === 'partner' ? input.partnerId : null, updatedAt: now,
    }
    const ledger: Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[] = []
    if (updatedExpense.chargeType === 'partner' && updatedExpense.partnerId) {
      const existing = relatedEntries[0]
      ledger.push({
        type: 'PartnerLedgerEntry', id: existing?.id ?? crypto.randomUUID(), fairId: updatedExpense.fairId,
        partnerId: updatedExpense.partnerId, transactionType: 'partner-charge',
        signedAmountPaise: -updatedExpense.amountPaise, sourceType: 'Expense', sourceId: updatedExpense.id,
        businessDate: updatedExpense.businessDate, updatedAt: now,
      })
    }
    const audit: Extract<EntityEnvelope, { type: 'AuditLog' }> = {
      type: 'AuditLog', id: crypto.randomUUID(), entityType: 'Expense', entityId: expense.id,
      operation: 'expense-edited', beforeSnapshot: { expense, ledgerEntries: relatedEntries },
      afterSnapshot: { expense: updatedExpense, ledgerEntries: ledger }, reason: correctionReason, createdAt: now,
    }
    const retainedLedgerIds = new Set(ledger.map((entry) => entry.id))
    const deleteIds = relatedEntries.filter((entry) => !retainedLedgerIds.has(entry.id)).map((entry) => entry.id)
    await this.repository.applyChanges(
      [updatedExpense, ...ledger, audit].map((payload) => toLocalRecord(payload, payload.id)),
      deleteIds,
    )
    return updatedExpense
  }

  list() { return this.repository.getAll('Expense') as Promise<Extract<EntityEnvelope, { type: 'Expense' }>[]> }
}

export class SettlementService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }
  async settle(input: Omit<Extract<EntityEnvelope, { type: 'PartnerSettlement' }>, 'type' | 'id' | 'updatedAt'>) {
    if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) throw new Error('Enter an amount greater than zero')
    const now = new Date().toISOString()
    const settlement: Extract<EntityEnvelope, { type: 'PartnerSettlement' }> = {
      type: 'PartnerSettlement', id: crypto.randomUUID(), updatedAt: now, ...input,
    }
    const signedAmountPaise = input.direction === 'paid-to-partner' ? -input.amountPaise : input.amountPaise
    const ledger: Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }> = {
      type: 'PartnerLedgerEntry', id: crypto.randomUUID(), fairId: input.fairId,
      partnerId: input.partnerId,
      transactionType: input.direction === 'paid-to-partner' ? 'settlement-paid' : 'settlement-received',
      signedAmountPaise, sourceType: 'PartnerSettlement', sourceId: settlement.id,
      businessDate: input.businessDate, updatedAt: now,
    }
    await this.repository.putMany([{ payload: settlement, id: settlement.id }, { payload: ledger, id: ledger.id }])
    return settlement
  }
}

export class ReconciliationService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }
  async closeDay(input: { fairId: string; businessDate: string; openingFloatPaise: number; reason: string }, physicalClosingCashPaise: number) {
    const payments = await this.repository.getAll('Payment') as Extract<EntityEnvelope, { type: 'Payment' }>[]
    const bills = await this.repository.getAll('SalesBill') as Extract<EntityEnvelope, { type: 'SalesBill' }>[]
    const postedIds = new Set(bills.filter((bill) => bill.status === 'posted' && bill.fairId === input.fairId && bill.businessDate === input.businessDate).map((bill) => bill.id))
    const cashSales = payments.filter((payment) => postedIds.has(payment.billId) && (payment.paymentMode === 'cash' || payment.paymentMode === 'split-cash')).reduce((sum, payment) => sum + payment.amountPaise, 0)
    const expenses = await this.repository.getAll('Expense') as Extract<EntityEnvelope, { type: 'Expense' }>[]
    const cashExpenses = expenses.filter((expense) => expense.fairId === input.fairId && expense.businessDate === input.businessDate && expense.paymentMode === 'cash').reduce((sum, expense) => sum + expense.amountPaise, 0)
    const settlements = await this.repository.getAll('PartnerSettlement') as Extract<EntityEnvelope, { type: 'PartnerSettlement' }>[]
    const cashSettlements = settlements.filter((settlement) => settlement.fairId === input.fairId && settlement.businessDate === input.businessDate && settlement.direction === 'paid-to-partner' && settlement.paymentMode === 'cash').reduce((sum, settlement) => sum + settlement.amountPaise, 0)
    const expectedClosingCashPaise = input.openingFloatPaise + cashSales - cashExpenses - cashSettlements
    const closing: Extract<EntityEnvelope, { type: 'DailyClosing' }> = {
      type: 'DailyClosing', id: crypto.randomUUID(), fairId: input.fairId, businessDate: input.businessDate,
      openingFloatPaise: input.openingFloatPaise, physicalClosingCashPaise, expectedClosingCashPaise,
      differencePaise: physicalClosingCashPaise - expectedClosingCashPaise, status: 'closed',
      reason: input.reason, updatedAt: new Date().toISOString(),
    }
    await this.repository.put(closing, closing.id)
    return closing
  }
}

export class ReportingService {
  constructor(repository: LocalRepository) { this.repository = repository }
  private repository: LocalRepository

  async salesByDay(fairId?: string) {
    const bills = await this.repository.getAll('SalesBill') as Extract<EntityEnvelope, { type: 'SalesBill' }>[]
    const totals: Record<string, { billCount: number; grossMrpPaise: number; netSalePaise: number }> = {}
    for (const bill of bills) {
      if (bill.status !== 'posted' || (fairId && bill.fairId !== fairId)) continue
      totals[bill.businessDate] ??= { billCount: 0, grossMrpPaise: 0, netSalePaise: 0 }
      totals[bill.businessDate].billCount += 1
      totals[bill.businessDate].grossMrpPaise += bill.grossMrpPaise
      totals[bill.businessDate].netSalePaise += bill.netSalePaise
    }
    return totals
  }

  async stockRemaining(fairId?: string) {
    const movements = await this.repository.getAll('InventoryMovement') as Extract<EntityEnvelope, { type: 'InventoryMovement' }>[]
    const totals: Record<string, number> = {}
    for (const movement of movements) {
      if (fairId && movement.fairId !== fairId) continue
      totals[movement.bookSupplyId] = (totals[movement.bookSupplyId] ?? 0) + movement.quantityDelta
    }
    return totals
  }
}

export class FairCloseService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }

  async closeFair(fairId: string, nextFairId: string | null, date: string, reason: string, classifications: Array<{ bookSupplyId: string; returned: number; carried: number; damaged: number; missing: number }>) {
    if (!reason.trim()) throw new Error('A reason is required')
    const now = new Date().toISOString()
    const payloads: Array<{ payload: EntityEnvelope; id?: string }> = []
    for (const item of classifications) {
      if ([item.returned, item.carried, item.damaged, item.missing].some((value) => !Number.isInteger(value) || value < 0)) throw new Error('Counts must be non-negative whole numbers')
      const movements = [
        ['return', -item.returned],
        ['damage', -item.damaged],
        ['adjustment', -item.missing],
      ] as const
      for (const [type, delta] of movements) {
        if (delta === 0) continue
        payloads.push({ payload: {
          type: 'InventoryMovement', id: crypto.randomUUID(), fairId, bookSupplyId: item.bookSupplyId,
          movementType: type, quantityDelta: delta, sourceType: 'FairClose', sourceId: fairId,
          businessDate: date, reason, updatedAt: now,
        } as Extract<EntityEnvelope, { type: 'InventoryMovement' }>, id: undefined })
      }
      if (item.carried > 0) {
        payloads.push({ payload: {
          type: 'InventoryMovement', id: crypto.randomUUID(), fairId, bookSupplyId: item.bookSupplyId,
          movementType: 'carry-forward', quantityDelta: -item.carried, sourceType: 'FairClose', sourceId: fairId,
          businessDate: date, reason, updatedAt: now,
        } as Extract<EntityEnvelope, { type: 'InventoryMovement' }>, id: undefined })
        if (nextFairId) {
          payloads.push({ payload: {
            type: 'InventoryMovement', id: crypto.randomUUID(), fairId: nextFairId, bookSupplyId: item.bookSupplyId,
            movementType: 'carry-forward', quantityDelta: item.carried, sourceType: 'FairClose', sourceId: fairId,
            businessDate: date, reason, updatedAt: now,
          } as Extract<EntityEnvelope, { type: 'InventoryMovement' }>, id: undefined })
        }
      }
    }
    const close: Extract<EntityEnvelope, { type: 'FairClosing' }> = {
      type: 'FairClosing', id: crypto.randomUUID(), fairId, nextFairId, businessDate: date, status: 'closed', reason, updatedAt: now,
    }
    payloads.push({ payload: close, id: close.id })
    await this.repository.putMany(payloads)
    return close
  }
}
