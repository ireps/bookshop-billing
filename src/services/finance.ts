import { LocalRepository, toLocalRecord } from '../db/localRepository'
import type { EntityEnvelope } from '../types/domain'
import { stockFromMovements } from './transactions'
import { todayLocal } from '../domain/dates'
import { expectedForDay, isCashPayment, recalculatedClosing } from '../domain/cashCheck'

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

/** Splits an amount (which may be negative) into `count` parts that differ by at most one paisa and add up exactly. */
export function splitEqually(totalPaise: number, count: number): number[] {
  if (count <= 0) return []
  const sign = totalPaise < 0 ? -1 : 1
  const base = Math.floor(Math.abs(totalPaise) / count)
  const extra = Math.abs(totalPaise) - base * count
  return Array.from({ length: count }, (_, index) => sign * (base + (index < extra ? 1 : 0)) || 0)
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

  /**
   * How OnlyCartoons' result is shared between its members: each keeps the earnings from their own books, and the
   * operating result (OnlyCartoons' share of sales less business expenses) is split equally. A leftover paisa goes to
   * the first members by name, so the parts always add up to the result.
   */
  async profitSplit(fairId?: string) {
    const [partners, entries, summary, expenses] = await Promise.all([
      this.repository.getAll('Partner') as Promise<Extract<EntityEnvelope, { type: 'Partner' }>[]>,
      this.repository.getAll('PartnerLedgerEntry') as Promise<Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[]>,
      this.salesSummary(fairId),
      this.repository.getAll('Expense') as Promise<Extract<EntityEnvelope, { type: 'Expense' }>[]>,
    ])
    const byName = (a: { name: string; id: string }, b: { name: string; id: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id)
    const members = partners.filter((partner) => partner.member).sort(byName)
    const sharedProfitPaise = summary.operatingResultPaise
    const parts = splitEqually(sharedProfitPaise, members.length)
    // Someone who paid an expense but is no longer a member is still paid back, with no share of the profit.
    const payers = partners.filter((partner) => !partner.member && expenses.some((expense) => expense.paidByPartnerId === partner.id && (!fairId || expense.fairId === fairId))).sort(byName)
    return {
      sharedProfitPaise,
      /** Members share the profit; rows after them are past members being paid back for expenses. */
      memberCount: members.length,
      members: [...members, ...payers].map((partner, index) => {
        const ownSalesPaise = entries
          .filter((entry) => entry.partnerId === partner.id && (!fairId || entry.fairId === fairId)
            && (entry.transactionType === 'sale-earnings' || entry.transactionType === 'sale-reversal'))
          .reduce((sum, entry) => sum + entry.signedAmountPaise, 0)
        const profitSharePaise = parts[index] ?? 0
        // Expenses the member paid from their own money are paid back to them from the pool.
        const expensesPaidPaise = expenses.filter((expense) => expense.paidByPartnerId === partner.id && (!fairId || expense.fairId === fairId))
          .reduce((sum, expense) => sum + expense.amountPaise, 0)
        return { partnerId: partner.id, name: partner.name, ownSalesPaise, profitSharePaise, expensesPaidPaise, totalPaise: ownSalesPaise + profitSharePaise + expensesPaidPaise }
      }),
    }
  }

  async salesSummary(fairId?: string) {
    const bills = await this.repository.getAll('SalesBill') as Extract<EntityEnvelope, { type: 'SalesBill' }>[]
    const lines = await this.repository.getAll('SalesLine') as Extract<EntityEnvelope, { type: 'SalesLine' }>[]
    const posted = bills.filter((bill) => bill.status === 'posted' && (!fairId || bill.fairId === fairId))
    const grossMrpPaise = posted.reduce((sum, bill) => sum + bill.grossMrpPaise, 0)
    const billedPaise = posted.reduce((sum, bill) => sum + bill.netSalePaise, 0)
    const postedIds = new Set(posted.map((bill) => bill.id))
    const returns = (await this.repository.getAll('SalesReturn') as Extract<EntityEnvelope, { type: 'SalesReturn' }>[])
      .filter((item) => postedIds.has(item.billId))
    const refundsPaise = returns.reduce((sum, item) => sum + item.refundPaise, 0)
    const earningsReversedPaise = returns.reduce((sum, item) => sum + item.lines.reduce((total, line) => total + line.partnerEarningsReversalPaise, 0), 0)
    const partnerEarningsPaise = lines
      .filter((line) => postedIds.has(line.billId))
      .reduce((sum, line) => sum + line.partnerEarningsPaise, 0) - earningsReversedPaise
    const discountShortfallPaise = lines
      .filter((line) => postedIds.has(line.billId))
      .reduce((sum, line) => sum + line.discountShortfallPaise, 0)
    const expenses = await this.repository.getAll('Expense') as Extract<EntityEnvelope, { type: 'Expense' }>[]
    const overheadPaise = expenses
      .filter((expense) => expense.chargeType === 'overhead' && (!fairId || expense.fairId === fairId))
      .reduce((sum, expense) => sum + expense.amountPaise, 0)
    const netSalePaise = billedPaise - refundsPaise
    // Money customers didn't pay; partners are still paid in full, so it's the store's loss.
    const shortPaidPaise = posted.reduce((sum, bill) => sum + (bill.shortPaidPaise ?? 0), 0)
    // Money customers paid above the bill total: the store keeps it.
    const overPaidPaise = posted.reduce((sum, bill) => sum + (bill.overPaidPaise ?? 0), 0)
    return {
      billCount: posted.length,
      refundsPaise,
      grossMrpPaise,
      netSalePaise,
      partnerEarningsPaise,
      storeRetainedPaise: netSalePaise - partnerEarningsPaise,
      discountShortfallPaise,
      overheadPaise,
      shortPaidPaise,
      overPaidPaise,
      operatingResultPaise: netSalePaise - partnerEarningsPaise - overheadPaise - shortPaidPaise + overPaidPaise,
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
    const [expenses, ledgerEntries, closings, bills, payments, settlements, returns] = await Promise.all([
      this.repository.getAll('Expense') as Promise<Extract<EntityEnvelope, { type: 'Expense' }>[]>,
      this.repository.getAll('PartnerLedgerEntry') as Promise<Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[]>,
      this.repository.getAll('DailyClosing') as Promise<Extract<EntityEnvelope, { type: 'DailyClosing' }>[]>,
      this.repository.getAll('SalesBill') as Promise<Extract<EntityEnvelope, { type: 'SalesBill' }>[]>,
      this.repository.getAll('Payment') as Promise<Extract<EntityEnvelope, { type: 'Payment' }>[]>,
      this.repository.getAll('PartnerSettlement') as Promise<Extract<EntityEnvelope, { type: 'PartnerSettlement' }>[]>,
      this.repository.getAll('SalesReturn') as Promise<Extract<EntityEnvelope, { type: 'SalesReturn' }>[]>,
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
    // Saved cash checks for the old and new day are worked out again with the changed expense.
    const updatedExpenses = expenses.map((item) => item.id === expense.id ? updatedExpense : item)
    const touched = closings.filter((closing) => [expense, updatedExpense].some((item) => item.fairId === closing.fairId && item.businessDate === closing.businessDate))
    const reworked = touched.map((closing) => recalculatedClosing(closing, { bills, payments, expenses: updatedExpenses, settlements, returns }, now))
    await this.repository.applyChanges(
      [updatedExpense, ...ledger, audit, ...reworked].map((payload) => toLocalRecord(payload, payload.id)),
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
    if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) throw new Error('Enter an amount greater than zero')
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

  async update(settlementId: string, input: Omit<Extract<EntityEnvelope, { type: 'PartnerSettlement' }>, 'type' | 'id' | 'updatedAt'>, correctionReason: string) {
    if (!correctionReason.trim()) throw new Error('A reason for editing the settlement is required')
    if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) throw new Error('Enter an amount greater than zero')
    const [settlements, ledgerEntries] = await Promise.all([
      this.repository.getAll('PartnerSettlement') as Promise<Extract<EntityEnvelope, { type: 'PartnerSettlement' }>[]>,
      this.repository.getAll('PartnerLedgerEntry') as Promise<Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[]>,
    ])
    const previous = settlements.find((item) => item.id === settlementId)
    if (!previous) throw new Error('Settlement not found')
    const related = ledgerEntries.filter((entry) => entry.sourceType === 'PartnerSettlement' && entry.sourceId === settlementId)
    const now = new Date().toISOString()
    const updated: Extract<EntityEnvelope, { type: 'PartnerSettlement' }> = { ...previous, ...input, updatedAt: now }
    const ledger: Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }> = {
      type: 'PartnerLedgerEntry', id: related[0]?.id ?? crypto.randomUUID(), fairId: updated.fairId,
      partnerId: updated.partnerId, transactionType: updated.direction === 'paid-to-partner' ? 'settlement-paid' : 'settlement-received',
      signedAmountPaise: updated.direction === 'paid-to-partner' ? -updated.amountPaise : updated.amountPaise,
      sourceType: 'PartnerSettlement', sourceId: updated.id, businessDate: updated.businessDate, updatedAt: now,
    }
    const audit: Extract<EntityEnvelope, { type: 'AuditLog' }> = {
      type: 'AuditLog', id: crypto.randomUUID(), entityType: 'PartnerSettlement', entityId: updated.id,
      operation: 'settlement-edited', beforeSnapshot: { settlement: previous, ledgerEntries: related },
      afterSnapshot: { settlement: updated, ledgerEntries: [ledger] }, reason: correctionReason, createdAt: now,
    }
    const records = [updated, ledger, audit].map((payload) => toLocalRecord(payload, payload.id))
    await this.repository.applyChanges(records, related.slice(1).map((entry) => entry.id))
    return updated
  }
}

export class ReconciliationService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }
  async closeDay(input: { fairId: string; businessDate: string; openingFloatPaise: number; reason: string; countedOnlinePaise?: number }, physicalClosingCashPaise: number) {
    return this.repository.transaction(async () => {
      await this.assertNoOtherClose(input.fairId, input.businessDate)
      const closing = await this.calculate(input, physicalClosingCashPaise)
      this.repository.requireTransaction()
      await this.repository.put(closing, closing.id)
      return closing
    })
  }

  private async assertNoOtherClose(fairId: string, businessDate: string, exceptId?: string) {
    const closings = await this.repository.getAll('DailyClosing') as Extract<EntityEnvelope, { type: 'DailyClosing' }>[]
    if (closings.some((item) => item.id !== exceptId && item.fairId === fairId && item.businessDate === businessDate)) {
      throw new Error(`This fair already has a daily cash check for ${businessDate}. Edit that one instead.`)
    }
  }

  async updateClosing(closingId: string, input: { fairId: string; businessDate: string; openingFloatPaise: number; countedOnlinePaise?: number }, physicalClosingCashPaise: number, correctionReason: string) {
    if (!correctionReason.trim()) throw new Error('A reason for editing the daily close is required')
    return this.repository.transaction(async () => {
      const previous = (await this.repository.getAll('DailyClosing') as Extract<EntityEnvelope, { type: 'DailyClosing' }>[])
        .find((item) => item.id === closingId)
      if (!previous) throw new Error('Daily close not found')
      await this.assertNoOtherClose(input.fairId, input.businessDate, closingId)
      const calculated = await this.calculate({ ...input, reason: correctionReason }, physicalClosingCashPaise)
      const updated = { ...calculated, id: previous.id, status: previous.status }
      const audit: Extract<EntityEnvelope, { type: 'AuditLog' }> = {
        type: 'AuditLog', id: crypto.randomUUID(), entityType: 'DailyClosing', entityId: updated.id,
        operation: 'daily-closing-edited', beforeSnapshot: previous, afterSnapshot: updated,
        reason: correctionReason, createdAt: updated.updatedAt,
      }
      this.repository.requireTransaction()
      await this.repository.applyChanges(
        [updated, audit].map((payload) => toLocalRecord(payload, payload.id)),
        [],
      )
      return updated
    })
  }

  /** The day's posted bills with what each paid in cash and online, and the totals. */
  async dayBills(fairId: string, businessDate: string) {
    const [bills, payments, expenses, settlements, returns, closings] = await Promise.all([
      this.repository.getAll('SalesBill') as Promise<Extract<EntityEnvelope, { type: 'SalesBill' }>[]>,
      this.repository.getAll('Payment') as Promise<Extract<EntityEnvelope, { type: 'Payment' }>[]>,
      this.repository.getAll('Expense') as Promise<Extract<EntityEnvelope, { type: 'Expense' }>[]>,
      this.repository.getAll('PartnerSettlement') as Promise<Extract<EntityEnvelope, { type: 'PartnerSettlement' }>[]>,
      this.repository.getAll('SalesReturn') as Promise<Extract<EntityEnvelope, { type: 'SalesReturn' }>[]>,
      this.repository.getAll('DailyClosing') as Promise<Extract<EntityEnvelope, { type: 'DailyClosing' }>[]>,
    ])
    // In bill-book and number order (A · 2 before A · 10), as they are in the bill books.
    const list = bills.filter((bill) => bill.status === 'posted' && bill.fairId === fairId && bill.businessDate === businessDate)
      .sort((left, right) => left.billBookCode.localeCompare(right.billBookCode, undefined, { numeric: true, sensitivity: 'base' })
        || left.billNumber.localeCompare(right.billNumber, undefined, { numeric: true, sensitivity: 'base' }))
      .map((bill) => {
        const own = payments.filter((payment) => payment.billId === bill.id)
        const cashPaise = own.filter(isCashPayment).reduce((sum, payment) => sum + payment.amountPaise, 0)
        const onlinePaise = own.filter((payment) => !isCashPayment(payment)).reduce((sum, payment) => sum + payment.amountPaise, 0)
        const mode: 'cash' | 'online' | 'split' | 'none' = cashPaise && onlinePaise ? 'split' : cashPaise ? 'cash' : onlinePaise ? 'online' : 'none'
        return { id: bill.id, label: `${bill.billBookCode} · ${bill.billNumber}`, netSalePaise: bill.netSalePaise, cashPaise, onlinePaise, mode }
      })
    // Bills saved or edited on this day but dated another day (parked, edited or backdated bills): their money is
    // not in this day's check, so they are listed for a look and can be moved onto this day.
    const otherDays = bills.filter((bill) => bill.status === 'posted' && bill.fairId === fairId && bill.businessDate !== businessDate
      && todayLocal(new Date(bill.updatedAt)) === businessDate)
      .sort((left, right) => left.updatedAt.localeCompare(right.updatedAt))
      .map((bill) => {
        const own = payments.filter((payment) => payment.billId === bill.id)
        return {
          id: bill.id, label: `${bill.billBookCode} · ${bill.billNumber}`, businessDate: bill.businessDate, netSalePaise: bill.netSalePaise,
          cashPaise: own.filter(isCashPayment).reduce((sum, payment) => sum + payment.amountPaise, 0),
          onlinePaise: own.filter((payment) => !isCashPayment(payment)).reduce((sum, payment) => sum + payment.amountPaise, 0),
        }
      })
    // Everything but the opening float, which the cashier types in.
    const breakdown = expectedForDay({ bills, payments, expenses, settlements, returns }, fairId, businessDate, 0)
    return {
      bills: list,
      otherDays,
      breakdown,
      closing: closings.find((closing) => closing.fairId === fairId && closing.businessDate === businessDate),
      cashPaise: list.reduce((sum, item) => sum + item.cashPaise, 0),
      onlinePaise: list.reduce((sum, item) => sum + item.onlinePaise, 0),
    }
  }

  private async calculate(input: { fairId: string; businessDate: string; openingFloatPaise: number; reason: string; countedOnlinePaise?: number }, physicalClosingCashPaise: number) {
    if (![input.openingFloatPaise, physicalClosingCashPaise].every((amount) => Number.isSafeInteger(amount) && amount >= 0)) {
      throw new Error('Closing cash amounts must be non-negative whole paise values')
    }
    if (input.countedOnlinePaise !== undefined && !(Number.isSafeInteger(input.countedOnlinePaise) && input.countedOnlinePaise >= 0)) {
      throw new Error('The online amount must be zero or more')
    }
    const [payments, bills, expenses, settlements, returns] = await Promise.all([
      this.repository.getAll('Payment') as Promise<Extract<EntityEnvelope, { type: 'Payment' }>[]>,
      this.repository.getAll('SalesBill') as Promise<Extract<EntityEnvelope, { type: 'SalesBill' }>[]>,
      this.repository.getAll('Expense') as Promise<Extract<EntityEnvelope, { type: 'Expense' }>[]>,
      this.repository.getAll('PartnerSettlement') as Promise<Extract<EntityEnvelope, { type: 'PartnerSettlement' }>[]>,
      this.repository.getAll('SalesReturn') as Promise<Extract<EntityEnvelope, { type: 'SalesReturn' }>[]>,
    ])
    const expected = expectedForDay({ payments, bills, expenses, settlements, returns }, input.fairId, input.businessDate, input.openingFloatPaise)
    const closing: Extract<EntityEnvelope, { type: 'DailyClosing' }> = {
      type: 'DailyClosing', id: crypto.randomUUID(), fairId: input.fairId, businessDate: input.businessDate,
      openingFloatPaise: input.openingFloatPaise, physicalClosingCashPaise, expectedClosingCashPaise: expected.expectedClosingCashPaise,
      differencePaise: physicalClosingCashPaise - expected.expectedClosingCashPaise, status: 'closed',
      reason: input.reason, updatedAt: new Date().toISOString(), expectedOnlinePaise: expected.expectedOnlinePaise,
    }
    if (input.countedOnlinePaise !== undefined) {
      closing.countedOnlinePaise = input.countedOnlinePaise
      closing.onlineDifferencePaise = input.countedOnlinePaise - expected.expectedOnlinePaise
    }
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

export interface FairCloseClassification { bookSupplyId: string; returned: number; carried: number; damaged: number; missing: number }

export class FairCloseService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }

  async closeFair(fairId: string, nextFairId: string | null, date: string, reason: string, classifications: FairCloseClassification[]) {
    return this.saveFairClose(fairId, nextFairId, date, reason, classifications)
  }

  async editFairClose(
    closeId: string, nextFairId: string | null, date: string, reason: string,
    classifications: FairCloseClassification[],
    correctionReason: string,
  ) {
    if (!correctionReason.trim()) throw new Error('A reason for editing the fair close is required')
    return this.saveFairClose('', nextFairId, date, reason, classifications, closeId, correctionReason)
  }

  private async saveFairClose(
    fairId: string, nextFairId: string | null, date: string, reason: string,
    classifications: FairCloseClassification[],
    closeId?: string, correctionReason?: string,
  ) {
    if (!reason.trim()) throw new Error('A reason is required')
    const parsedDate = Date.parse(`${date}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsedDate) || new Date(parsedDate).toISOString().slice(0, 10) !== date) {
      throw new Error('Enter a valid fair closing date')
    }
    if (new Set(classifications.map((item) => item.bookSupplyId)).size !== classifications.length) throw new Error('A supply can only be classified once')
    for (const item of classifications) {
      if ([item.returned, item.carried, item.damaged, item.missing].some((value) => !Number.isSafeInteger(value) || value < 0)) throw new Error('Counts must be non-negative whole numbers')
    }
    return this.repository.transaction(() => this.writeFairClose(fairId, nextFairId, date, reason, classifications, closeId, correctionReason))
  }

  private async writeFairClose(
    fairId: string, nextFairId: string | null, date: string, reason: string,
    classifications: FairCloseClassification[], closeId?: string, correctionReason?: string,
  ) {
    const [closings, allMovements, fairs, supplies, books] = await Promise.all([
      this.repository.getAll('FairClosing') as Promise<Extract<EntityEnvelope, { type: 'FairClosing' }>[]>,
      this.repository.getAll('InventoryMovement') as Promise<Extract<EntityEnvelope, { type: 'InventoryMovement' }>[]>,
      this.repository.getAll('Fair') as Promise<Extract<EntityEnvelope, { type: 'Fair' }>[]>,
      this.repository.getAll('BookSupply') as Promise<Extract<EntityEnvelope, { type: 'BookSupply' }>[]>,
      this.repository.getAll('Book') as Promise<Extract<EntityEnvelope, { type: 'Book' }>[]>,
    ])
    const previous = closeId ? closings.find((item) => item.id === closeId) : undefined
    if (closeId && !previous) throw new Error('Fair close not found')
    const targetFairId = previous?.fairId ?? fairId
    if (nextFairId === targetFairId) throw new Error('A fair cannot carry inventory forward to itself')
    if (!previous && closings.some((item) => item.fairId === targetFairId && item.status === 'closed')) {
      throw new Error('This fair is already closed; edit its existing fair-close entry')
    }
    const previousMovements = previous
      ? allMovements.filter((movement) => movement.sourceType === 'FairClose'
        && (movement.sourceId === previous.id || movement.sourceId === previous.fairId))
      : []
    if (previous && closings.filter((item) => item.fairId === previous.fairId).length > 1
      && previousMovements.some((movement) => movement.sourceId === previous.fairId)) {
      throw new Error('Legacy fair-close movements cannot be matched to one close because this fair has multiple close records')
    }
    const fair = fairs.find((item) => item.id === targetFairId)
    if (!fair) throw new Error('Fair not found')
    if (nextFairId) {
      const nextFair = fairs.find((item) => item.id === nextFairId)
      if (!nextFair) throw new Error('The fair to carry stock to was not found')
      if (nextFair.status === 'closed') throw new Error(`${nextFair.name} is closed, so stock cannot be carried to it`)
    }

    // Every copy the fair holds (before this close) must be classified exactly once.
    const previousIds = new Set(previousMovements.map((movement) => movement.id))
    const stock = stockFromMovements(allMovements.filter((movement) => !previousIds.has(movement.id)), targetFairId)
    const classifiedBySupply = new Map(classifications.map((item) => [item.bookSupplyId, item.returned + item.carried + item.damaged + item.missing]))
    for (const supplyId of new Set([...Object.keys(stock), ...classifiedBySupply.keys()])) {
      const expected = stock[supplyId] ?? 0
      const classified = classifiedBySupply.get(supplyId) ?? 0
      if (classified !== expected) {
        const supply = supplies.find((item) => item.id === supplyId)
        const title = books.find((book) => book.id === supply?.bookId)?.title ?? 'A book'
        throw new Error(`${title}: returned + carried + damaged + missing must add up to the ${expected} in stock at this fair (now ${classified}).`)
      }
    }
    const now = new Date().toISOString()
    const close: Extract<EntityEnvelope, { type: 'FairClosing' }> = {
      type: 'FairClosing', id: previous?.id ?? crypto.randomUUID(), fairId: targetFairId,
      nextFairId, businessDate: date, status: 'closed', reason, updatedAt: now,
    }
    const newMovements: Extract<EntityEnvelope, { type: 'InventoryMovement' }>[] = []
    for (const item of classifications) {
      const movements = [
        ['return', -item.returned],
        ['damage', -item.damaged],
        ['adjustment', -item.missing],
      ] as const
      for (const [type, delta] of movements) {
        if (delta === 0) continue
        newMovements.push({
          type: 'InventoryMovement', id: crypto.randomUUID(), fairId: targetFairId, bookSupplyId: item.bookSupplyId,
          movementType: type, quantityDelta: delta, sourceType: 'FairClose', sourceId: close.id,
          businessDate: date, reason, updatedAt: now,
        })
      }
      if (item.carried > 0) {
        newMovements.push({
          type: 'InventoryMovement', id: crypto.randomUUID(), fairId: targetFairId, bookSupplyId: item.bookSupplyId,
          movementType: 'carry-forward', quantityDelta: -item.carried, sourceType: 'FairClose', sourceId: close.id,
          businessDate: date, reason, updatedAt: now,
        })
        if (nextFairId) {
          newMovements.push({
            type: 'InventoryMovement', id: crypto.randomUUID(), fairId: nextFairId, bookSupplyId: item.bookSupplyId,
            movementType: 'carry-forward', quantityDelta: item.carried, sourceType: 'FairClose', sourceId: close.id,
            businessDate: date, reason, updatedAt: now,
          })
        }
      }
    }
    // On an edit, removing carry-forward from a fair that has since sold those copies must not leave it below zero.
    const resultingMovements = [...allMovements.filter((movement) => !previousIds.has(movement.id)), ...newMovements]
    for (const otherFairId of new Set(previousMovements.map((movement) => movement.fairId).filter((id) => id !== targetFairId))) {
      const otherStock = stockFromMovements(resultingMovements, otherFairId)
      if (Object.values(otherStock).some((quantity) => quantity < 0)) {
        const name = fairs.find((item) => item.id === otherFairId)?.name ?? 'The next fair'
        throw new Error(`${name} has already sold some of the carried copies, so this change would push its stock below zero.`)
      }
    }
    const audit: Extract<EntityEnvelope, { type: 'AuditLog' }> = {
      type: 'AuditLog', id: crypto.randomUUID(), entityType: 'FairClosing', entityId: close.id,
      operation: previous ? 'fair-closing-edited' : 'fair-closing-posted',
      beforeSnapshot: previous ? { close: previous, movements: previousMovements } : null,
      afterSnapshot: { close, movements: newMovements }, reason: correctionReason ?? reason, createdAt: now,
    }
    const closedFair: Extract<EntityEnvelope, { type: 'Fair' }> = { ...fair, status: 'closed', updatedAt: now }
    const records = [close, closedFair, ...newMovements, audit].map((payload) => toLocalRecord(payload, payload.id))
    this.repository.requireTransaction()
    await this.repository.applyChanges(records, previousMovements.map((movement) => movement.id))
    return close
  }
}
