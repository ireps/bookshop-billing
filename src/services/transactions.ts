import { EncryptedRepository } from '../db/encryptedRepository'
import type { EntityEnvelope } from '../types/domain'
import { largestRemainderAllocation, mrpSaleLine } from '../domain/pricing'

export interface ReceiptLineInput { bookSupplyId: string; quantity: number }

export class InventoryService {
  private repository: EncryptedRepository
  constructor(repository: EncryptedRepository) { this.repository = repository }

  async receive(fairId: string, partnerId: string, reference: string, businessDate: string, lines: ReceiptLineInput[], notes = '') {
    if (lines.length === 0 || lines.some((line) => !Number.isInteger(line.quantity) || line.quantity <= 0)) throw new Error('Enter at least one positive quantity')
    const now = new Date().toISOString()
    const receipt: Extract<EntityEnvelope, { type: 'InventoryReceipt' }> = {
      type: 'InventoryReceipt', id: crypto.randomUUID(), fairId, partnerId, receiptReference: reference,
      businessDate, notes, status: 'posted', updatedAt: now,
    }
    const payloads: Array<{ payload: EntityEnvelope; id?: string }> = [{ payload: receipt, id: receipt.id }]
    for (const line of lines) {
      const movement: Extract<EntityEnvelope, { type: 'InventoryMovement' }> = {
        type: 'InventoryMovement', id: crypto.randomUUID(), fairId, bookSupplyId: line.bookSupplyId,
        movementType: 'receipt', quantityDelta: line.quantity, sourceType: 'InventoryReceipt',
        sourceId: receipt.id, businessDate, reason: '', updatedAt: now,
      }
      payloads.push({ payload: movement, id: movement.id })
    }
    await this.repository.putMany(payloads)
    return receipt
  }

  async availableStock(fairId?: string): Promise<Record<string, number>> {
    const movements = await this.repository.getAll('InventoryMovement') as Extract<EntityEnvelope, { type: 'InventoryMovement' }>[]
    const result: Record<string, number> = {}
    for (const movement of movements) {
      if (fairId && movement.fairId !== fairId) continue
      result[movement.bookSupplyId] = (result[movement.bookSupplyId] ?? 0) + movement.quantityDelta
    }
    return result
  }

  async adjust(fairId: string, bookSupplyId: string, countedQuantity: number, reason: string, businessDate: string) {
    if (!reason.trim()) throw new Error('A reason is required')
    const current = (await this.availableStock(fairId))[bookSupplyId] ?? 0
    const delta = countedQuantity - current
    if (delta === 0) return
    const now = new Date().toISOString()
    const movement: Extract<EntityEnvelope, { type: 'InventoryMovement' }> = {
      type: 'InventoryMovement', id: crypto.randomUUID(), fairId, bookSupplyId, movementType: 'adjustment',
      quantityDelta: delta, sourceType: 'StockCount', sourceId: crypto.randomUUID(), businessDate, reason, updatedAt: now,
    }
    const audit: Extract<EntityEnvelope, { type: 'AuditLog' }> = {
      type: 'AuditLog', id: crypto.randomUUID(), entityType: 'BookSupply', entityId: bookSupplyId,
      operation: 'stock-adjustment', beforeSnapshot: { quantity: current }, afterSnapshot: { quantity: countedQuantity },
      reason, createdAt: now,
    }
    await this.repository.putMany([{ payload: movement, id: movement.id }, { payload: audit, id: audit.id }])
  }

  async reverseOrVoidMovement(sourceId: string, fairId: string, businessDate: string, reason: string) {
    if (!reason.trim()) throw new Error('A reason is required')
    const movements = await this.repository.getAll('InventoryMovement') as Extract<EntityEnvelope, { type: 'InventoryMovement' }>[]
    const originals = movements.filter((movement) => movement.sourceId === sourceId)
    const now = new Date().toISOString()
    const reversals = originals.map((movement) => ({
      payload: {
        type: 'InventoryMovement',
        id: crypto.randomUUID(),
        fairId,
        bookSupplyId: movement.bookSupplyId,
        movementType: 'return',
        quantityDelta: -movement.quantityDelta,
        sourceType: 'Correction',
        sourceId,
        businessDate,
        reason,
        updatedAt: now,
      } as Extract<EntityEnvelope, { type: 'InventoryMovement' }>,
    }))
    await this.repository.putMany(reversals)
  }
}

export interface SaleLineInput {
  bookSupplyId: string
  quantity: number
  mrpUnitPaise: number
  storeShareBps: number
  bookId: string
  creatorPartnerId: string
  settlementPartnerId: string
}

export class SalesService {
  private repository: EncryptedRepository
  constructor(repository: EncryptedRepository) { this.repository = repository }

  async saveSale(input: {
    fairId: string; billBookCode: string; billNumber: string; businessDate: string;
    lines: SaleLineInput[]; comboPricePaise?: number; paymentMode: 'cash' | 'online' | 'split';
    cashPaise?: number; onlinePaise?: number; onlineReference?: string;
  }) {
    if (!input.billNumber.trim()) throw new Error('Physical bill number is required')
    if (input.lines.length === 0) throw new Error('At least one bill line is required')
    const bills = await this.repository.getAll('SalesBill') as Extract<EntityEnvelope, { type: 'SalesBill' }>[]
    if (bills.some((bill) => bill.status === 'posted' && bill.fairId === input.fairId && bill.billBookCode === input.billBookCode && bill.billNumber === input.billNumber)) {
      throw new Error(`Bill ${input.billNumber} is already recorded in this bill book`)
    }
    const stock = await new InventoryService(this.repository).availableStock(input.fairId)
    for (const line of input.lines) {
      if (line.quantity <= 0) throw new Error('Quantity must be positive')
      if ((stock[line.bookSupplyId] ?? 0) < line.quantity) throw new Error('Not enough stock')
    }
    const grossMrpPaise = input.lines.reduce((sum, line) => sum + line.quantity * line.mrpUnitPaise, 0)
    const isCombo = input.comboPricePaise !== undefined
    const netSalePaise = isCombo ? input.comboPricePaise! : grossMrpPaise - Math.floor(grossMrpPaise * 1000 / 10_000)
    if (netSalePaise < 0 || netSalePaise > grossMrpPaise) throw new Error('Invalid selling amount')
    const allocations = isCombo
      ? largestRemainderAllocation(input.lines.map((line) => line.quantity * line.mrpUnitPaise), netSalePaise)
      : input.lines.map((line) => line.quantity * line.mrpUnitPaise - Math.floor(line.quantity * line.mrpUnitPaise * 1000 / 10_000))
    const cashPaise = input.paymentMode === 'cash' ? netSalePaise : input.paymentMode === 'split' ? input.cashPaise ?? 0 : 0
    const onlinePaise = input.paymentMode === 'online' ? netSalePaise : input.paymentMode === 'split' ? input.onlinePaise ?? 0 : 0
    if (cashPaise + onlinePaise !== netSalePaise) throw new Error('Payment amounts must add up exactly to the bill total')

    const now = new Date().toISOString()
    const billId = crypto.randomUUID()
    const bill: Extract<EntityEnvelope, { type: 'SalesBill' }> = {
      type: 'SalesBill', id: billId, fairId: input.fairId, billBookCode: input.billBookCode,
      billNumber: input.billNumber, businessDate: input.businessDate, enteredAt: now,
      grossMrpPaise, discountPaise: grossMrpPaise - netSalePaise, netSalePaise, status: 'posted', updatedAt: now,
    }
    const payloads: Array<{ payload: EntityEnvelope; id?: string }> = [{ payload: bill, id: billId }]
    const ledgerPayloads: EntityEnvelope[] = []
    input.lines.forEach((line, index) => {
      const lineGross = line.quantity * line.mrpUnitPaise
      const lineNet = allocations[index]
      const calculation = mrpSaleLine(lineGross, lineNet, line.storeShareBps)
      const entitlement = calculation.storeShareEntitlementPaise
      const partnerEarnings = calculation.partnerEarningsPaise
      const lineId = crypto.randomUUID()
      const salesLine: Extract<EntityEnvelope, { type: 'SalesLine' }> = {
        type: 'SalesLine', id: lineId, billId: billId, bookSupplyId: line.bookSupplyId,
        bookId: line.bookId, creatorPartnerId: line.creatorPartnerId, settlementPartnerId: line.settlementPartnerId,
        quantity: line.quantity, mrpUnitPaise: line.mrpUnitPaise, grossAmountPaise: lineGross,
        discountPaise: lineGross - lineNet, netSellingAmountPaise: lineNet,
        storeShareBpsSnapshot: line.storeShareBps, storeShareEntitlementPaise: entitlement,
        partnerEarningsPaise: partnerEarnings, discountShortfallPaise: calculation.discountShortfallPaise, updatedAt: now,
      }
      payloads.push({ payload: salesLine, id: lineId })
      payloads.push({ payload: {
        type: 'InventoryMovement', id: crypto.randomUUID(), fairId: input.fairId, bookSupplyId: line.bookSupplyId,
        movementType: 'sale', quantityDelta: -line.quantity, sourceType: 'SalesBill', sourceId: billId,
        businessDate: input.businessDate, reason: '', updatedAt: now,
      } as Extract<EntityEnvelope, { type: 'InventoryMovement' }>, id: undefined })
      if (partnerEarnings > 0) {
        ledgerPayloads.push({
          type: 'PartnerLedgerEntry', id: crypto.randomUUID(), fairId: input.fairId,
          partnerId: line.settlementPartnerId, transactionType: 'sale-earnings',
          signedAmountPaise: partnerEarnings, sourceType: 'SalesBill', sourceId: billId,
          businessDate: input.businessDate, updatedAt: now,
        } as Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>)
      }
    })
    for (const ledger of ledgerPayloads) payloads.push({ payload: ledger, id: ledger.id })
    if (cashPaise > 0) payloads.push({ payload: { type: 'Payment', id: crypto.randomUUID(), billId, paymentMode: 'cash', amountPaise: cashPaise, reference: '', updatedAt: now } as Extract<EntityEnvelope, { type: 'Payment' }>, id: undefined })
    if (onlinePaise > 0) payloads.push({ payload: { type: 'Payment', id: crypto.randomUUID(), billId, paymentMode: 'online', amountPaise: onlinePaise, reference: input.onlineReference ?? '', updatedAt: now } as Extract<EntityEnvelope, { type: 'Payment' }>, id: undefined })
    const audit: Extract<EntityEnvelope, { type: 'AuditLog' }> = {
      type: 'AuditLog', id: crypto.randomUUID(), entityType: 'SalesBill', entityId: billId,
      operation: 'posted', beforeSnapshot: null, afterSnapshot: bill, reason: 'Bill saved', createdAt: now,
    }
    payloads.push({ payload: audit, id: audit.id })
    await this.repository.putMany(payloads)
    return bill
  }

  async voidSale(billId: string, fairId: string, businessDate: string, reason: string) {
    if (!reason.trim()) throw new Error('A reason is required')
    const bills = await this.repository.getAll('SalesBill') as Extract<EntityEnvelope, { type: 'SalesBill' }>[]
    const bill = bills.find((item) => item.id === billId)
    if (!bill) throw new Error('Bill not found')
    if (bill.status === 'void') throw new Error('Bill is already void')
    const lines = await this.repository.getAll('SalesLine') as Extract<EntityEnvelope, { type: 'SalesLine' }>[]
    const ledger = await this.repository.getAll('PartnerLedgerEntry') as Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[]
    const now = new Date().toISOString()
    bill.status = 'void'; bill.updatedAt = now
    const payloads: Array<{ payload: EntityEnvelope; id?: string }> = [{ payload: bill, id: bill.id }]
    for (const line of lines.filter((item) => item.billId === billId)) {
      payloads.push({ payload: {
        type: 'InventoryMovement', id: crypto.randomUUID(), fairId, bookSupplyId: line.bookSupplyId,
        movementType: 'return', quantityDelta: line.quantity, sourceType: 'SalesBillVoid', sourceId: billId,
        businessDate, reason, updatedAt: now,
      } as Extract<EntityEnvelope, { type: 'InventoryMovement' }>, id: undefined })
    }
    for (const entry of ledger.filter((item) => item.sourceId === billId && item.transactionType === 'sale-earnings')) {
      payloads.push({ payload: {
        type: 'PartnerLedgerEntry', id: crypto.randomUUID(), fairId, partnerId: entry.partnerId,
        transactionType: 'sale-reversal', signedAmountPaise: -entry.signedAmountPaise,
        sourceType: 'SalesBillVoid', sourceId: billId, businessDate, updatedAt: now,
      } as Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>, id: undefined })
    }
    payloads.push({ payload: {
      type: 'AuditLog', id: crypto.randomUUID(), entityType: 'SalesBill', entityId: billId,
      operation: 'void', beforeSnapshot: { status: 'posted' }, afterSnapshot: bill, reason, createdAt: now,
    } as Extract<EntityEnvelope, { type: 'AuditLog' }>, id: undefined })
    await this.repository.putMany(payloads)
  }
}
