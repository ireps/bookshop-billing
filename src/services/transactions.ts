import { LocalRepository, toLocalRecord } from '../db/localRepository'
import type { EntityEnvelope, ParkedDraft } from '../types/domain'
import { inactiveBooksInPack, inactivePackMessage } from './comboPacks'
import { isCashPayment, recalculatedClosing } from '../domain/cashCheck'
import { largestRemainderAllocation, mrpSaleLine, supplyPriceAtDate } from '../domain/pricing'
import { fixedShareLine, saleShareLine, type ShareBasis } from '../domain/shareBasis'

export interface ReceiptLineInput { bookSupplyId: string; quantity: number }

function validateBusinessDate(date: string) {
  const parsedDate = Date.parse(`${date}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsedDate) || new Date(parsedDate).toISOString().slice(0, 10) !== date) {
    throw new Error('Enter a valid business date')
  }
}

function snapshotQuantity(snapshot: unknown): number | undefined {
  if (typeof snapshot !== 'object' || snapshot === null || !('quantity' in snapshot)) return undefined
  const quantity = snapshot.quantity
  return typeof quantity === 'number' ? quantity : undefined
}

function snapshotNumber(snapshot: unknown, key: string): number | undefined {
  if (typeof snapshot !== 'object' || snapshot === null || !(key in snapshot)) return undefined
  const value = snapshot[key as keyof typeof snapshot]
  return typeof value === 'number' ? value : undefined
}

export function stockFromMovements(movements: Extract<EntityEnvelope, { type: 'InventoryMovement' }>[], fairId?: string): Record<string, number> {
  const result: Record<string, number> = {}
  for (const movement of movements) {
    if (fairId && movement.fairId !== fairId) continue
    result[movement.bookSupplyId] = (result[movement.bookSupplyId] ?? 0) + movement.quantityDelta
  }
  return result
}

export class InventoryService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }

  async receive(fairId: string, businessDate: string, lines: ReceiptLineInput[], notes = '') {
    if (lines.length === 0 || lines.some((line) => !Number.isInteger(line.quantity) || line.quantity <= 0)) throw new Error('Enter at least one positive quantity')
    const supplies = await this.repository.getAll('BookSupply') as Extract<EntityEnvelope, { type: 'BookSupply' }>[]
    const linesByPartner = new Map<string, ReceiptLineInput[]>()
    for (const line of lines) {
      const supply = supplies.find((item) => item.id === line.bookSupplyId)
      if (!supply) throw new Error('A selected book supply could not be found')
      const partnerLines = linesByPartner.get(supply.settlementPartnerId) ?? []
      partnerLines.push(line)
      linesByPartner.set(supply.settlementPartnerId, partnerLines)
    }
    const now = new Date().toISOString()
    const payloads: Array<{ payload: EntityEnvelope; id?: string }> = []
    for (const [partnerId, partnerLines] of linesByPartner) {
      const receipt: Extract<EntityEnvelope, { type: 'InventoryReceipt' }> = {
        type: 'InventoryReceipt', id: crypto.randomUUID(), fairId, partnerId, receiptReference: '',
        businessDate, notes, status: 'posted', updatedAt: now,
      }
      payloads.push({ payload: receipt, id: receipt.id })
      for (const line of partnerLines) {
        const movement: Extract<EntityEnvelope, { type: 'InventoryMovement' }> = {
          type: 'InventoryMovement', id: crypto.randomUUID(), fairId, bookSupplyId: line.bookSupplyId,
          movementType: 'receipt', quantityDelta: line.quantity, sourceType: 'InventoryReceipt',
          sourceId: receipt.id, businessDate, reason: '', updatedAt: now,
        }
        payloads.push({ payload: movement, id: movement.id })
      }
    }
    await this.repository.putMany(payloads)
    return payloads.filter((item) => item.payload.type === 'InventoryReceipt').map((item) => item.payload)
  }

  // Returns Dexie's promise (not an async function) so it can be awaited inside repository.transaction().
  availableStock(fairId?: string): Promise<Record<string, number>> {
    return this.repository.getAll('InventoryMovement')
      .then((movements) => stockFromMovements(movements as Extract<EntityEnvelope, { type: 'InventoryMovement' }>[], fairId))
  }

  async editReceipt(receiptId: string, businessDate: string, lines: ReceiptLineInput[], notes: string, reason: string) {
    if (!reason.trim()) throw new Error('A reason for editing the receipt is required')
    validateBusinessDate(businessDate)
    if (lines.some((line) => !Number.isSafeInteger(line.quantity) || line.quantity < 0)) throw new Error('Receipt quantities must be non-negative whole numbers')
    if (!lines.some((line) => line.quantity > 0)) throw new Error('A receipt must include at least one positive quantity')
    if (new Set(lines.map((line) => line.bookSupplyId)).size !== lines.length) throw new Error('A supply can only appear once on a receipt')
    await this.repository.transaction(() => this.saveReceiptEdit(receiptId, businessDate, lines, notes, reason))
  }

  private async saveReceiptEdit(receiptId: string, businessDate: string, lines: ReceiptLineInput[], notes: string, reason: string) {
    const [receipts, existingMovements, supplies] = await Promise.all([
      this.repository.getAll('InventoryReceipt') as Promise<Extract<EntityEnvelope, { type: 'InventoryReceipt' }>[]>,
      this.repository.getAll('InventoryMovement') as Promise<Extract<EntityEnvelope, { type: 'InventoryMovement' }>[]>,
      this.repository.getAll('BookSupply') as Promise<Extract<EntityEnvelope, { type: 'BookSupply' }>[]>,
    ])
    const receipt = receipts.find((item) => item.id === receiptId)
    if (!receipt || receipt.status !== 'posted') throw new Error('Only posted receipts can be edited')
    const oldMovements = existingMovements.filter((movement) => movement.sourceType === 'InventoryReceipt' && movement.sourceId === receipt.id)
    if (!oldMovements.length) throw new Error('No inventory movements were found for this receipt')

    for (const movement of oldMovements) {
      const supply = supplies.find((item) => item.id === movement.bookSupplyId)
      if (!supply || supply.settlementPartnerId !== receipt.partnerId) {
        throw new Error('A receipt supply no longer belongs to its original settlement partner')
      }
    }
    const movementBySupply = new Map(oldMovements.map((movement) => [movement.bookSupplyId, movement]))
    const stock = await this.availableStock(receipt.fairId)
    const newQuantity = new Map(lines.map((line) => [line.bookSupplyId, line.quantity]))
    for (const supplyId of new Set([...movementBySupply.keys(), ...newQuantity.keys()])) {
      const change = (newQuantity.get(supplyId) ?? 0) - (movementBySupply.get(supplyId)?.quantityDelta ?? 0)
      if ((stock[supplyId] ?? 0) + change < 0) {
        throw new Error('This change would push stock below zero because some of these copies were already sold or moved. Correct those first.')
      }
    }
    const movements: Extract<EntityEnvelope, { type: 'InventoryMovement' }>[] = []
    const now = new Date().toISOString()
    for (const line of lines.filter((item) => item.quantity > 0)) {
      const supply = supplies.find((item) => item.id === line.bookSupplyId)
      if (!supply) throw new Error('A selected book supply could not be found')
      if (supply.settlementPartnerId !== receipt.partnerId) throw new Error('Receipt supplies must belong to the same settlement partner')
      const existing = movementBySupply.get(line.bookSupplyId)
      movements.push(existing
        ? { ...existing, quantityDelta: line.quantity, businessDate, updatedAt: now }
        : {
          type: 'InventoryMovement', id: crypto.randomUUID(), fairId: receipt.fairId, bookSupplyId: line.bookSupplyId,
          movementType: 'receipt', quantityDelta: line.quantity, sourceType: 'InventoryReceipt',
          sourceId: receipt.id, businessDate, reason: '', updatedAt: now,
        })
    }

    const updatedReceipt = { ...receipt, businessDate, notes, updatedAt: now }
    const audit: Extract<EntityEnvelope, { type: 'AuditLog' }> = {
      type: 'AuditLog', id: crypto.randomUUID(), entityType: 'InventoryReceipt', entityId: receipt.id,
      operation: 'inventory-receipt-edited', beforeSnapshot: { receipt, movements: oldMovements },
      afterSnapshot: { receipt: updatedReceipt, movements }, reason, createdAt: now,
    }
    const retainedIds = new Set(movements.map((movement) => movement.id))
    const deleteIds = oldMovements.filter((movement) => !retainedIds.has(movement.id)).map((movement) => movement.id)
    this.repository.requireTransaction()
    const records = [updatedReceipt, ...movements, audit].map((payload) => toLocalRecord(payload, payload.id))
    await this.repository.applyChanges(records, deleteIds)
  }

  /** Posts the difference between the counted and calculated stock. Returns false when they matched and nothing was posted. */
  async adjust(fairId: string, bookSupplyId: string, countedQuantity: number, reason: string, businessDate: string): Promise<boolean> {
    return await this.postCount(fairId, [{ bookSupplyId, countedQuantity }], reason, businessDate) > 0
  }

  /**
   * Posts a whole physical count in one transaction: one adjustment (with its own audit, so it stays editable)
   * for each book whose count differs from the calculated stock. Returns how many were posted.
   */
  async postCount(fairId: string, counts: Array<{ bookSupplyId: string; countedQuantity: number }>, reason: string, businessDate: string): Promise<number> {
    if (!reason.trim()) throw new Error('A reason is required')
    if (counts.some((count) => !Number.isSafeInteger(count.countedQuantity) || count.countedQuantity < 0)) throw new Error('Count must be a non-negative whole number')
    if (new Set(counts.map((count) => count.bookSupplyId)).size !== counts.length) throw new Error('Each book can only be counted once per posting')
    validateBusinessDate(businessDate)
    return this.repository.transaction(async () => {
      const stock = await this.availableStock(fairId)
      const now = new Date().toISOString()
      const payloads: Array<{ payload: EntityEnvelope; id: string }> = []
      for (const { bookSupplyId, countedQuantity } of counts) {
        const current = stock[bookSupplyId] ?? 0
        const delta = countedQuantity - current
        if (delta === 0) continue
        const sourceId = crypto.randomUUID()
        const movement: Extract<EntityEnvelope, { type: 'InventoryMovement' }> = {
          type: 'InventoryMovement', id: crypto.randomUUID(), fairId, bookSupplyId, movementType: 'adjustment',
          quantityDelta: delta, sourceType: 'StockCount', sourceId, businessDate, reason, updatedAt: now,
        }
        const audit: Extract<EntityEnvelope, { type: 'AuditLog' }> = {
          type: 'AuditLog', id: `stock-count-audit:${sourceId}`, entityType: 'BookSupply', entityId: bookSupplyId,
          operation: 'stock-adjustment', beforeSnapshot: { quantity: current }, afterSnapshot: { quantity: countedQuantity },
          reason, createdAt: now,
        }
        payloads.push({ payload: movement, id: movement.id }, { payload: audit, id: audit.id })
      }
      if (!payloads.length) return 0
      this.repository.requireTransaction()
      await this.repository.putMany(payloads)
      return payloads.length / 2
    })
  }

  async editStockCount(movementId: string, countedQuantity: number, businessDate: string, reason: string) {
    if (!reason.trim()) throw new Error('A reason for editing the stock count is required')
    if (!Number.isSafeInteger(countedQuantity) || countedQuantity < 0) throw new Error('Count must be a non-negative whole number')
    validateBusinessDate(businessDate)
    const [movements, audits] = await Promise.all([
      this.repository.getAll('InventoryMovement') as Promise<Extract<EntityEnvelope, { type: 'InventoryMovement' }>[]>,
      this.repository.getAll('AuditLog') as Promise<Extract<EntityEnvelope, { type: 'AuditLog' }>[]>,
    ])
    const movement = movements.find((item) => item.id === movementId)
    if (!movement || movement.sourceType !== 'StockCount' || movement.movementType !== 'adjustment') {
      throw new Error('Physical stock count posting not found')
    }
    const audit = audits.find((item) => item.id === `stock-count-audit:${movement.sourceId}`)
      ?? audits.find((item) => item.entityType === 'BookSupply'
        && item.entityId === movement.bookSupplyId
        && item.operation === 'stock-adjustment'
        && item.createdAt === movement.updatedAt)
    const previousEdit = audits.filter((item) => item.entityType === 'InventoryMovement'
      && item.entityId === movement.id && item.operation === 'stock-count-edited')
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0]
    const previousCount = snapshotNumber(previousEdit?.beforeSnapshot, 'baselineQuantity')
      ?? snapshotQuantity(audit?.beforeSnapshot)
    if (previousCount === undefined) {
      throw new Error('The original stock count audit could not be found')
    }
    if (!Number.isSafeInteger(previousCount) || previousCount < 0) throw new Error('The original stock count audit is invalid')

    const now = new Date().toISOString()
    const updatedMovement = { ...movement, quantityDelta: countedQuantity - previousCount, businessDate, updatedAt: now }
    const editAudit: Extract<EntityEnvelope, { type: 'AuditLog' }> = {
      type: 'AuditLog', id: crypto.randomUUID(), entityType: 'InventoryMovement', entityId: movement.id,
      operation: 'stock-count-edited',
      beforeSnapshot: { movement, countedQuantity: previousCount + movement.quantityDelta, baselineQuantity: previousCount },
      afterSnapshot: { movement: updatedMovement, countedQuantity },
      reason, createdAt: now,
    }
    await this.repository.applyChanges(
      [updatedMovement, editAudit].map((payload) => toLocalRecord(payload, payload.id)),
      [],
    )
  }

}

type SalesReturn = Extract<EntityEnvelope, { type: 'SalesReturn' }>

export interface ReturnInput {
  billId: string
  businessDate: string
  items: Array<{ salesLineId: string; quantity: number }>
  refundMode: 'cash' | 'online'
  reason: string
}

export interface BillDetail {
  bill: Extract<EntityEnvelope, { type: 'SalesBill' }>
  fairName: string
  fairOpen: boolean
  lines: Array<{ line: Extract<EntityEnvelope, { type: 'SalesLine' }>; title: string; supplierName: string; returnedQuantity: number; creatorId?: string; creatorName?: string }>
  payments: Extract<EntityEnvelope, { type: 'Payment' }>[]
  returns: SalesReturn[]
  audits: Extract<EntityEnvelope, { type: 'AuditLog' }>[]
}

/** Copies of each sales line already returned. */
export function returnedBySalesLine(returns: SalesReturn[]): Record<string, number> {
  const result: Record<string, number> = {}
  for (const item of returns) for (const line of item.lines) result[line.salesLineId] = (result[line.salesLineId] ?? 0) + line.quantity
  return result
}

export interface SaleLineInput {
  bookSupplyId: string
  quantity: number
  mrpUnitPaise: number
  saleUnitPaise: number
  /** Ignored: the share is the settlement partner's default, or the bill's own share when it is edited. */
  storeShareBps?: number
  bundleShareBps?: number
  /** Left out of the discount on the whole bill: this book keeps its price. */
  noBillDiscount?: boolean
  bookId: string
  creatorPartnerId: string
  settlementPartnerId: string
}

export interface SaleInput {
  fairId: string; billBookCode: string; billNumber: string; businessDate: string;
  lines: SaleLineInput[]; comboPricePaise?: number;
  /** Taken off the whole bill and spread over every book by its amount; each book's share rules then apply. */
  billDiscountPaise?: number;
  /** Combo packs on the bill; each adds one copy of every book in the pack per pack sold. */
  /** pricePaise sells one pack at another price on this bill (the saved pack keeps its price). */
  packs?: { comboPackId: string; quantity: number; pricePaise?: number }[]; paymentMode: 'cash' | 'online' | 'split';
  cashPaise?: number; onlinePaise?: number; onlineReference?: string; editingBillId?: string; correctionReason?: string;
  /** Paise the customer paid less than the total (a store loss; partners are still paid in full). */
  shortPaidPaise?: number;
  /** Paise the customer paid above the total (the store's gain; partners are paid as usual). */
  overPaidPaise?: number;
  /** The parked bill this sale finishes; it is removed in the same transaction. */
  parkedBillId?: string;
}

export interface ParkInput { fairId: string; billBookCode: string; billNumber: string; businessDate: string; note: string; draft: ParkedDraft; parkedBillId?: string }
type ParkedBillRecord = Extract<EntityEnvelope, { type: 'ParkedBill' }>

const parkedLabel = (parked: { billBookCode: string; billNumber: string }) => `${parked.billBookCode} · ${parked.billNumber}`

function assertFairOpen(fairs: Extract<EntityEnvelope, { type: 'Fair' }>[], fairId: string) {
  const fair = fairs.find((item) => item.id === fairId)
  if (!fair) throw new Error('Fair not found')
  if (fair.status === 'closed') throw new Error(`${fair.name} is closed. To change its sales, set it back to Active in Settings → Fairs.`)
}

type SalesBillRecord = Extract<EntityEnvelope, { type: 'SalesBill' }>

export class SalesService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }

  async nextBillNumber(fairId: string, billBookCode: string): Promise<number> {
    const [counters, bills] = await Promise.all([
      this.repository.getAll('BillBookCounter') as Promise<Extract<EntityEnvelope, { type: 'BillBookCounter' }>[]>,
      this.repository.getAll('SalesBill') as Promise<Extract<EntityEnvelope, { type: 'SalesBill' }>[]>,
    ])
    const counter = counters.find((item) => item.fairId === fairId && item.billBookCode === billBookCode)
    if (counter) return counter.nextNumber
    const highest = bills
      .filter((bill) => bill.fairId === fairId && bill.billBookCode === billBookCode)
      .map((bill) => Number(bill.billNumber))
      .filter((number) => Number.isSafeInteger(number) && number >= 0)
      .reduce((max, number) => Math.max(max, number), 0)
    return highest + 1
  }

  /** Validates and saves a bill. The duplicate and stock checks and all writes happen in one transaction. */
  async saveSale(input: SaleInput) {
    if (!input.billNumber.trim()) throw new Error('Physical bill number is required')
    if (input.lines.length === 0 && !input.packs?.length) throw new Error('At least one bill line is required')
    if (input.packs?.length && input.comboPricePaise !== undefined) throw new Error('A typed combo price cannot be used with combo packs')
    if (input.editingBillId && !input.correctionReason?.trim()) throw new Error('A reason for editing the bill is required')
    return this.repository.transaction(() => this.writeSale(input))
  }

  /**
   * The books of the combo packs on a bill, each with its part of the pack price. A pack already on an edited bill keeps
   * the price and shares it was sold at; a new pack uses its current set-up and must be active.
   */
  // Not async: it returns Dexie's own promise, so the bill's transaction carries on after it.
  private packLines(input: SaleInput, oldLines: Extract<EntityEnvelope, { type: 'SalesLine' }>[],
    supplies: Extract<EntityEnvelope, { type: 'BookSupply' }>[], books: Extract<EntityEnvelope, { type: 'Book' }>[]) {
    const packs = input.packs ?? []
    return this.repository.getAll('ComboPack').then((all) => {
    const definitions = all as Extract<EntityEnvelope, { type: 'ComboPack' }>[]
    return packs.flatMap(({ comboPackId, quantity, pricePaise }) => {
      if (!Number.isInteger(quantity) || quantity <= 0) throw new Error('Pack quantity must be a positive whole number')
      const sold = oldLines.filter((line) => line.comboPackId === comboPackId)
      const pack = definitions.find((item) => item.id === comboPackId)
      // weight: what the pack price is split by. Book prices in the pack (or, on an edited bill, the amounts the books were
      // sold at) when there are any, so each book keeps its exact amount; otherwise the books' shares.
      let terms: { name: string; pricePaise: number; items: { bookSupplyId: string; packShareBps: number; storeShareBps: number; weight?: number; fixed?: number; keepFixed?: boolean }[] }
      if (sold.length > 0) {
        terms = { name: sold[0].comboPackName ?? pack?.name ?? 'Combo pack', pricePaise: sold[0].comboPackPricePaise ?? 0,
          items: sold.map((line) => ({ bookSupplyId: line.bookSupplyId, packShareBps: line.comboPackShareBps ?? 0, storeShareBps: line.storeShareBpsSnapshot, weight: line.netSellingAmountPaise + (line.billDiscountPartPaise ?? 0), fixed: line.fixedPartnerUnitPaise, keepFixed: true })) }
      } else {
        if (!pack) throw new Error('Combo pack not found')
        if (!pack.active) throw new Error(`${pack.name} is inactive. Make it active in Partners → Combo packs to sell it.`)
        const inactive = inactiveBooksInPack(pack, supplies, books)
        if (inactive.length) throw new Error(inactivePackMessage(pack.name, inactive))
        terms = { ...pack, items: pack.items.map((item) => ({ ...item, weight: item.pricePaise })) }
      }
      if (pricePaise !== undefined) {
        if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) throw new Error(`Enter a valid price for ${terms.name}`)
        const mrp = terms.items.reduce((sum, item) => {
          const supply = supplies.find((entry) => entry.id === item.bookSupplyId)
          return sum + (supply ? supplyPriceAtDate(supply, input.businessDate).mrpPaise : 0)
        }, 0)
        if (pricePaise > mrp) throw new Error(`${terms.name} can’t be sold for more than its books’ MRP (₹${(mrp / 100).toFixed(2)})`)
        terms = { ...terms, pricePaise }
      }
      const weights = terms.items.map((item) => item.weight)
      const total = (list: (number | undefined)[]) => list.every((weight) => weight !== undefined) ? list.reduce((sum: number, weight) => sum + (weight ?? 0), 0) : 0
      const shares = terms.items.map((item) => item.packShareBps)
      // Weights that add up to nothing fall back to the shares, then to equal parts, so a split never fails.
      const chosen = total(weights) > 0 ? weights as number[] : total(shares) > 0 ? shares : terms.items.map(() => 1)
      const parts = largestRemainderAllocation(chosen, terms.pricePaise * quantity)
      return terms.items.map((item, index) => {
        const supply = supplies.find((entry) => entry.id === item.bookSupplyId)
        if (!supply) throw new Error(`A book in ${terms.name} was not found`)
        return {
          bookSupplyId: supply.id, quantity, mrpUnitPaise: supplyPriceAtDate(supply, input.businessDate).mrpPaise, netPaise: parts[index],
          storeShareBps: item.storeShareBps, packShareBps: item.packShareBps, comboPackId, comboPackName: terms.name, comboPackPricePaise: terms.pricePaise,
          // An edited bill keeps how it was sold; a new sale uses the book's fixed amount, if it has one.
          fixedUnitPaise: item.keepFixed ? item.fixed : supply.partnerFixedPaise,
          bookId: supply.bookId, creatorPartnerId: books.find((book) => book.id === supply.bookId)?.creatorPartnerId ?? supply.settlementPartnerId,
          settlementPartnerId: supply.settlementPartnerId,
        }
      })
    })
    })
  }

  private async writeSale(input: SaleInput) {
    const [bills, fairs] = await Promise.all([
      this.repository.getAll('SalesBill') as Promise<Extract<EntityEnvelope, { type: 'SalesBill' }>[]>,
      this.repository.getAll('Fair') as Promise<Extract<EntityEnvelope, { type: 'Fair' }>[]>,
    ])
    const previousBill = input.editingBillId ? bills.find((bill) => bill.id === input.editingBillId) : undefined
    if (input.editingBillId && (!previousBill || previousBill.status !== 'posted')) throw new Error('Only posted bills can be edited')
    if (previousBill && (await this.repository.getAll('SalesReturn') as SalesReturn[]).some((item) => item.billId === previousBill.id)) {
      throw new Error('This bill has returned books, so it cannot be edited. Use Return books on the Bills screen for further changes.')
    }
    assertFairOpen(fairs, input.fairId)
    if (previousBill && previousBill.fairId !== input.fairId) assertFairOpen(fairs, previousBill.fairId)
    if (bills.some((bill) => bill.id !== input.editingBillId && bill.status === 'posted' && bill.fairId === input.fairId && bill.billBookCode === input.billBookCode && bill.billNumber === input.billNumber)) {
      throw new Error(`Bill ${input.billNumber} is already recorded in this bill book`)
    }
    const allParked = await this.repository.getAll('ParkedBill') as ParkedBillRecord[]
    const blocking = allParked.find((item) => item.id !== input.parkedBillId && item.fairId === input.fairId && item.billBookCode === input.billBookCode && item.billNumber === input.billNumber)
    if (blocking) throw new Error(`Bill ${parkedLabel(blocking)} is parked. Resume it from Parked bills on the Sales screen, or use another number.`)
    if (input.parkedBillId && !allParked.some((item) => item.id === input.parkedBillId)) throw new Error('This parked bill was already saved or discarded')
    const [supplies, books, partners] = await Promise.all([
      this.repository.getAll('BookSupply') as Promise<Extract<EntityEnvelope, { type: 'BookSupply' }>[]>,
      this.repository.getAll('Book') as Promise<Extract<EntityEnvelope, { type: 'Book' }>[]>,
      this.repository.getAll('Partner') as Promise<Extract<EntityEnvelope, { type: 'Partner' }>[]>,
    ])
    const [existingLines, existingPayments, movements, ledgerEntries, counters] = await Promise.all([
      this.repository.getAll('SalesLine') as Promise<Extract<EntityEnvelope, { type: 'SalesLine' }>[]>,
      this.repository.getAll('Payment') as Promise<Extract<EntityEnvelope, { type: 'Payment' }>[]>,
      this.repository.getAll('InventoryMovement') as Promise<Extract<EntityEnvelope, { type: 'InventoryMovement' }>[]>,
      this.repository.getAll('PartnerLedgerEntry') as Promise<Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[]>,
      this.repository.getAll('BillBookCounter') as Promise<Extract<EntityEnvelope, { type: 'BillBookCounter' }>[]>,
    ])
    const oldLines = existingLines.filter((line) => line.billId === input.editingBillId)
    const oldPayments = existingPayments.filter((payment) => payment.billId === input.editingBillId)
    const oldMovements = movements.filter((movement) => movement.sourceType === 'SalesBill' && movement.sourceId === input.editingBillId)
    const oldLedgerEntries = ledgerEntries.filter((entry) => entry.sourceType === 'SalesBill' && entry.sourceId === input.editingBillId)
    const stock = stockFromMovements(movements, input.fairId)
    if (previousBill?.fairId === input.fairId) {
      for (const movement of oldMovements) {
        stock[movement.bookSupplyId] = (stock[movement.bookSupplyId] ?? 0) - movement.quantityDelta
      }
    }
    // Each line's book, partners and share come from its price line, not from the screen. An edited bill keeps the
    // share it was sold at; a new line uses the settlement partner's default share.
    const soldShare = new Map(oldLines.filter((line) => !line.comboPackId).map((line) => [line.bookSupplyId, line.storeShareBpsSnapshot]))
    // The basis (MRP or sale price) follows the share: an edited line keeps the one it was sold at.
    const soldFixed = new Map(oldLines.filter((line) => !line.comboPackId).map((line) => [line.bookSupplyId, line.fixedPartnerUnitPaise]))
    const soldBasis = new Map(oldLines.filter((line) => !line.comboPackId).map((line) => [line.bookSupplyId, (line.shareBasisSnapshot ?? 'mrp') as ShareBasis]))
    const lines = input.lines.map((line) => {
      const supply = supplies.find((item) => item.id === line.bookSupplyId)
      if (!supply) throw new Error('Price line not found')
      const partner = partners.find((item) => item.id === supply.settlementPartnerId)
      const storeShareBps = soldShare.get(supply.id) ?? partner?.defaultStoreShareBps
      if (storeShareBps === undefined) throw new Error('The supplier of this book was not found')
      const shareBasis: ShareBasis = soldShare.has(supply.id) ? soldBasis.get(supply.id) ?? 'mrp' : partner?.shareBasis ?? 'mrp'
      const creatorPartnerId = books.find((item) => item.id === supply.bookId)?.creatorPartnerId ?? line.creatorPartnerId
      // A fixed amount per copy on the book's price line wins over the %; an edited line keeps how it was sold.
      const fixedUnitPaise = soldShare.has(supply.id) ? soldFixed.get(supply.id) : supply.partnerFixedPaise
      return { ...line, storeShareBps, shareBasis, fixedUnitPaise, bookId: supply.bookId, creatorPartnerId, settlementPartnerId: supply.settlementPartnerId }
    })
    const packLines = await this.packLines(input, oldLines, supplies, books)
    const requested: Record<string, number> = {}
    for (const line of packLines) {
      requested[line.bookSupplyId] = (requested[line.bookSupplyId] ?? 0) + line.quantity
      if ((stock[line.bookSupplyId] ?? 0) < requested[line.bookSupplyId]) throw new Error('Not enough stock')
    }
    for (const line of lines) {
      if (!Number.isInteger(line.quantity) || line.quantity <= 0) throw new Error('Quantity must be a positive whole number')
      requested[line.bookSupplyId] = (requested[line.bookSupplyId] ?? 0) + line.quantity
      if (!Number.isSafeInteger(line.mrpUnitPaise) || line.mrpUnitPaise < 0 || !Number.isSafeInteger(line.saleUnitPaise) || line.saleUnitPaise < 0 || line.saleUnitPaise > line.mrpUnitPaise) throw new Error('Sale price must be between zero and MRP')
      if ((stock[line.bookSupplyId] ?? 0) < requested[line.bookSupplyId]) throw new Error('Not enough stock')
    }
    const packMrpPaise = packLines.reduce((sum, line) => sum + line.quantity * line.mrpUnitPaise, 0)
    const packSalePaise = packLines.reduce((sum, line) => sum + line.netPaise, 0)
    const grossMrpPaise = lines.reduce((sum, line) => sum + line.quantity * line.mrpUnitPaise, 0) + packMrpPaise
    const isCombo = input.comboPricePaise !== undefined
    const regularSalePaise = lines.reduce((sum, line) => sum + line.quantity * line.saleUnitPaise, 0)
    const subtotalPaise = (isCombo ? input.comboPricePaise! : regularSalePaise) + packSalePaise
    const billDiscountPaise = input.billDiscountPaise ?? 0
    if (!Number.isSafeInteger(billDiscountPaise) || billDiscountPaise < 0) throw new Error('Enter the discount in rupees')
    if (billDiscountPaise > subtotalPaise) throw new Error('The discount can’t be more than the bill total')
    const netSalePaise = subtotalPaise - billDiscountPaise
    if (!Number.isSafeInteger(grossMrpPaise) || !Number.isSafeInteger(regularSalePaise) || !Number.isSafeInteger(netSalePaise) || netSalePaise < 0 || netSalePaise > grossMrpPaise) {
      throw new Error('Invalid selling amount')
    }
    if (isCombo && input.comboPricePaise! > regularSalePaise) throw new Error('Combo pack price cannot exceed the regular sale total')
    const hasCustomBundleShares = lines.some((line) => line.bundleShareBps !== undefined)
    if (hasCustomBundleShares && !isCombo) throw new Error('Custom book percentages require a combo pack price')
    if (hasCustomBundleShares && (lines.some((line) => !Number.isSafeInteger(line.bundleShareBps)
      || (line.bundleShareBps ?? -1) < 0 || (line.bundleShareBps ?? 10_001) > 10_000)
      || lines.reduce((sum, line) => sum + (line.bundleShareBps ?? 0), 0) !== 10_000)) {
      throw new Error('Combo book percentages must total 100%')
    }
    const allocations = isCombo
      ? largestRemainderAllocation(
        hasCustomBundleShares
          ? lines.map((line) => line.bundleShareBps!)
          : lines.map((line) => line.quantity * line.mrpUnitPaise),
        input.comboPricePaise!,
      )
      : lines.map((line) => line.quantity * line.saleUnitPaise)
    // Each book (pack books too) gives up its part of a discount on the whole bill, in proportion to what it sells for.
    const discountParts = new Array<number>(lines.length + packLines.length).fill(0)
    if (billDiscountPaise > 0) {
      const before = [...allocations, ...packLines.map((line) => line.netPaise)]
      // Books marked "no discount" keep their amount; the rest share the whole discount.
      const takesPart = before.map((_, index) => index >= lines.length || !lines[index].noBillDiscount)
      const eligible = before.reduce((sum, value, index) => sum + (takesPart[index] ? value : 0), 0)
      if (billDiscountPaise > eligible) throw new Error('The discount can’t be more than the books it applies to')
      const shares = largestRemainderAllocation(before.map((value, index) => takesPart[index] ? value : 0), billDiscountPaise)
      const spread = before.map((value, index) => value - shares[index])
      spread.forEach((value, index) => { discountParts[index] = before[index] - value })
      allocations.splice(0, allocations.length, ...spread.slice(0, lines.length))
      packLines.forEach((line, index) => { line.netPaise = spread[lines.length + index] })
    }
    const shortPaidPaise = input.shortPaidPaise ?? 0
    if (!Number.isSafeInteger(shortPaidPaise) || shortPaidPaise < 0 || shortPaidPaise > netSalePaise) throw new Error('The short amount must be between zero and the bill total')
    const overPaidPaise = input.overPaidPaise ?? 0
    if (!Number.isSafeInteger(overPaidPaise) || overPaidPaise < 0) throw new Error('The extra amount must be zero or more')
    if (overPaidPaise > 0 && shortPaidPaise > 0) throw new Error('A bill can’t be paid both less and more')
    const received = netSalePaise - shortPaidPaise + overPaidPaise
    const cashPaise = input.paymentMode === 'cash' ? received : input.paymentMode === 'split' ? input.cashPaise ?? 0 : 0
    const onlinePaise = input.paymentMode === 'online' ? received : input.paymentMode === 'split' ? input.onlinePaise ?? 0 : 0
    if (cashPaise < 0 || onlinePaise < 0 || cashPaise + onlinePaise !== received) {
      throw new Error(shortPaidPaise ? 'Payment amounts plus the short amount must add up to the bill total'
        : overPaidPaise ? 'Payment amounts must add up to the bill total plus the extra' : 'Payment amounts must add up exactly to the bill total')
    }

    const now = new Date().toISOString()
    const billId = input.editingBillId ?? crypto.randomUUID()
    const bill: Extract<EntityEnvelope, { type: 'SalesBill' }> = {
      type: 'SalesBill', id: billId, fairId: input.fairId, billBookCode: input.billBookCode,
      billNumber: input.billNumber, businessDate: input.businessDate, enteredAt: previousBill?.enteredAt ?? now,
      grossMrpPaise, discountPaise: grossMrpPaise - netSalePaise, netSalePaise,
      bundleAllocationType: isCombo ? (hasCustomBundleShares ? 'custom' : 'mrp') : undefined,
      status: 'posted', updatedAt: now,
    }
    if (previousBill?.review) bill.review = previousBill.review
    if (shortPaidPaise > 0) bill.shortPaidPaise = shortPaidPaise
    if (overPaidPaise > 0) bill.overPaidPaise = overPaidPaise
    if (billDiscountPaise > 0) bill.billDiscountPaise = billDiscountPaise
    const payloads: Array<{ payload: EntityEnvelope; id?: string }> = [{ payload: bill, id: billId }]
    const ledgerPayloads: EntityEnvelope[] = []
    lines.forEach((line, index) => {
      const lineGross = line.quantity * line.mrpUnitPaise
      const lineNet = allocations[index]
      const calculation = line.fixedUnitPaise !== undefined ? fixedShareLine(lineNet, line.fixedUnitPaise * line.quantity)
        : line.shareBasis === 'sale' ? saleShareLine(lineNet, line.storeShareBps) : mrpSaleLine(lineGross, lineNet, line.storeShareBps)
      const entitlement = calculation.storeShareEntitlementPaise
      const partnerEarnings = calculation.partnerEarningsPaise
      const lineId = crypto.randomUUID()
      const salesLine: Extract<EntityEnvelope, { type: 'SalesLine' }> = {
        type: 'SalesLine', id: lineId, billId: billId, bookSupplyId: line.bookSupplyId,
        bookId: line.bookId, creatorPartnerId: line.creatorPartnerId, settlementPartnerId: line.settlementPartnerId,
        quantity: line.quantity, mrpUnitPaise: line.mrpUnitPaise, saleUnitPaise: line.saleUnitPaise, grossAmountPaise: lineGross,
        discountPaise: lineGross - lineNet, netSellingAmountPaise: lineNet,
        bundleShareBpsSnapshot: isCombo && hasCustomBundleShares ? line.bundleShareBps : undefined,
        storeShareBpsSnapshot: line.storeShareBps, storeShareEntitlementPaise: entitlement,
        partnerEarningsPaise: partnerEarnings, discountShortfallPaise: calculation.discountShortfallPaise, updatedAt: now,
      }
      if (discountParts[index]) salesLine.billDiscountPartPaise = discountParts[index]
      if (line.noBillDiscount && billDiscountPaise > 0) salesLine.noBillDiscount = true
      if (line.fixedUnitPaise !== undefined) salesLine.fixedPartnerUnitPaise = line.fixedUnitPaise
      else if (line.shareBasis === 'sale') salesLine.shareBasisSnapshot = 'sale'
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
    packLines.forEach((line, packIndex) => {
      const discountPart = discountParts[lines.length + packIndex]
      const lineGross = line.quantity * line.mrpUnitPaise
      // OnlyCartoons takes its % of this book's part of the pack price; the supplier gets the rest.
      const fixedPartner = line.fixedUnitPaise !== undefined ? line.fixedUnitPaise * line.quantity : undefined
      const entitlement = fixedPartner !== undefined ? line.netPaise - fixedPartner : Math.round(line.netPaise * line.storeShareBps / 10_000)
      const partnerEarnings = line.netPaise - entitlement
      const lineId = crypto.randomUUID()
      payloads.push({ payload: {
        type: 'SalesLine', id: lineId, billId, bookSupplyId: line.bookSupplyId, bookId: line.bookId, creatorPartnerId: line.creatorPartnerId,
        settlementPartnerId: line.settlementPartnerId, quantity: line.quantity, mrpUnitPaise: line.mrpUnitPaise, grossAmountPaise: lineGross,
        discountPaise: lineGross - line.netPaise, netSellingAmountPaise: line.netPaise,
        comboPackId: line.comboPackId, comboPackName: line.comboPackName, comboPackPricePaise: line.comboPackPricePaise, comboPackShareBps: line.packShareBps,
        storeShareBpsSnapshot: line.storeShareBps, storeShareEntitlementPaise: entitlement, partnerEarningsPaise: partnerEarnings,
        discountShortfallPaise: 0, updatedAt: now,
        ...(line.fixedUnitPaise !== undefined ? { fixedPartnerUnitPaise: line.fixedUnitPaise } : {}),
        ...(discountPart ? { billDiscountPartPaise: discountPart } : {}),
      } satisfies Extract<EntityEnvelope, { type: 'SalesLine' }>, id: lineId })
      payloads.push({ payload: {
        type: 'InventoryMovement', id: crypto.randomUUID(), fairId: input.fairId, bookSupplyId: line.bookSupplyId,
        movementType: 'sale', quantityDelta: -line.quantity, sourceType: 'SalesBill', sourceId: billId,
        businessDate: input.businessDate, reason: '', updatedAt: now,
      } satisfies Extract<EntityEnvelope, { type: 'InventoryMovement' }>, id: undefined })
      if (partnerEarnings > 0) {
        ledgerPayloads.push({
          type: 'PartnerLedgerEntry', id: crypto.randomUUID(), fairId: input.fairId, partnerId: line.settlementPartnerId,
          transactionType: 'sale-earnings', signedAmountPaise: partnerEarnings, sourceType: 'SalesBill', sourceId: billId,
          businessDate: input.businessDate, updatedAt: now,
        })
      }
    })
    for (const ledger of ledgerPayloads) payloads.push({ payload: ledger, id: ledger.id })
    if (cashPaise > 0) payloads.push({ payload: { type: 'Payment', id: crypto.randomUUID(), billId, paymentMode: 'cash', amountPaise: cashPaise, reference: '', updatedAt: now } as Extract<EntityEnvelope, { type: 'Payment' }>, id: undefined })
    if (onlinePaise > 0) payloads.push({ payload: { type: 'Payment', id: crypto.randomUUID(), billId, paymentMode: 'online', amountPaise: onlinePaise, reference: input.onlineReference ?? '', updatedAt: now } as Extract<EntityEnvelope, { type: 'Payment' }>, id: undefined })
    if (!input.editingBillId) {
      const audit: Extract<EntityEnvelope, { type: 'AuditLog' }> = {
        type: 'AuditLog', id: crypto.randomUUID(), entityType: 'SalesBill', entityId: billId,
        operation: 'posted', beforeSnapshot: null, afterSnapshot: bill, reason: 'Bill saved', createdAt: now,
      }
      payloads.push({ payload: audit, id: audit.id })
    }
    const currentCounter = counters.find((counter) => counter.fairId === input.fairId && counter.billBookCode === input.billBookCode)
    const numericBillNumber = Number(input.billNumber)
    const nextNumber = Number.isSafeInteger(numericBillNumber) && numericBillNumber >= 0
      ? Math.max(currentCounter?.nextNumber ?? 1, numericBillNumber + 1)
      : currentCounter?.nextNumber ?? 1
    const counter: Extract<EntityEnvelope, { type: 'BillBookCounter' }> = {
      type: 'BillBookCounter',
      id: currentCounter?.id ?? `bill-counter:${input.fairId}:${input.billBookCode}`,
      fairId: input.fairId,
      billBookCode: input.billBookCode,
      nextNumber,
      updatedAt: now,
    }
    payloads.push({ payload: counter, id: counter.id })
    const deleteIds = [...oldLines, ...oldPayments, ...oldMovements, ...oldLedgerEntries].map((record) => record.id)
    if (input.parkedBillId) {
      deleteIds.push(input.parkedBillId)
      payloads.push({ payload: {
        type: 'AuditLog', id: crypto.randomUUID(), entityType: 'ParkedBill', entityId: input.parkedBillId, operation: 'parked-saved',
        beforeSnapshot: allParked.find((item) => item.id === input.parkedBillId) ?? null, afterSnapshot: { billId }, reason: `Saved as bill ${input.billBookCode} · ${input.billNumber}`, createdAt: now,
      } })
    }
    // Deleting the old sale movements already returns their stock to the old fair, including when the bill moves fair.
    if (previousBill && input.correctionReason) {
      const afterRecords = payloads.map((item) => item.payload)
      const audit: Extract<EntityEnvelope, { type: 'AuditLog' }> = {
        type: 'AuditLog', id: crypto.randomUUID(), entityType: 'SalesBill', entityId: billId,
        operation: 'sales-bill-edited',
        beforeSnapshot: {
          bill: previousBill, lines: oldLines, payments: oldPayments, movements: oldMovements, ledgerEntries: oldLedgerEntries,
        },
        afterSnapshot: {
          bill,
          lines: afterRecords.filter((record): record is Extract<EntityEnvelope, { type: 'SalesLine' }> => record.type === 'SalesLine' && record.billId === billId),
          payments: afterRecords.filter((record): record is Extract<EntityEnvelope, { type: 'Payment' }> => record.type === 'Payment' && record.billId === billId),
          movements: afterRecords.filter((record): record is Extract<EntityEnvelope, { type: 'InventoryMovement' }> => record.type === 'InventoryMovement' && record.sourceId === billId),
          ledgerEntries: afterRecords.filter((record): record is Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }> => record.type === 'PartnerLedgerEntry' && record.sourceType === 'SalesBill' && record.sourceId === billId),
        },
        reason: input.correctionReason, createdAt: now,
      }
      payloads.push({ payload: audit, id: audit.id })
    }
    this.repository.requireTransaction()
    await this.repository.applyChanges(payloads.map((item) => toLocalRecord(item.payload, item.id)), deleteIds)
    return bill
  }

  /**
   * Takes back some copies from a posted bill: stock returns to the bill's fair, and the refund and partner earnings
   * reversed are the line's amounts pro rata. Amounts are worked out on the running total returned, so once every copy
   * is back the refunds add up exactly to the line's amount.
   */
  async returnBooks(input: ReturnInput): Promise<SalesReturn> {
    if (!input.reason.trim()) throw new Error('A reason for the return is required')
    validateBusinessDate(input.businessDate)
    if (input.items.length === 0 || input.items.some((item) => !Number.isInteger(item.quantity) || item.quantity <= 0)) {
      throw new Error('Return quantities must be whole numbers above zero')
    }
    if (new Set(input.items.map((item) => item.salesLineId)).size !== input.items.length) throw new Error('Each book can only be listed once per return')
    if (input.refundMode !== 'cash' && input.refundMode !== 'online') throw new Error('Refund must be cash or online')
    return this.repository.transaction(async () => {
      const [bills, fairs, lines, returns, books] = await Promise.all([
        this.repository.getAll('SalesBill') as Promise<Extract<EntityEnvelope, { type: 'SalesBill' }>[]>,
        this.repository.getAll('Fair') as Promise<Extract<EntityEnvelope, { type: 'Fair' }>[]>,
        this.repository.getAll('SalesLine') as Promise<Extract<EntityEnvelope, { type: 'SalesLine' }>[]>,
        this.repository.getAll('SalesReturn') as Promise<SalesReturn[]>,
        this.repository.getAll('Book') as Promise<Extract<EntityEnvelope, { type: 'Book' }>[]>,
      ])
      const bill = bills.find((item) => item.id === input.billId)
      if (!bill) throw new Error('Bill not found')
      if (bill.status !== 'posted') throw new Error('Only posted bills can take returns')
      assertFairOpen(fairs, bill.fairId)
      if (input.businessDate < bill.businessDate) throw new Error('A return cannot be dated before the sale')
      const alreadyReturned = returnedBySalesLine(returns.filter((item) => item.billId === bill.id))
      const now = new Date().toISOString()
      const returnId = crypto.randomUUID()
      const payloads: Array<{ payload: EntityEnvelope; id?: string }> = []
      const returnLines = input.items.map((item) => {
        const line = lines.find((candidate) => candidate.id === item.salesLineId && candidate.billId === bill.id)
        if (!line) throw new Error('That book is not on this bill')
        const before = alreadyReturned[line.id] ?? 0
        const left = line.quantity - before
        if (item.quantity > left) {
          const title = books.find((book) => book.id === line.bookId)?.title ?? 'this book'
          throw new Error(`Only ${left} of ${title} can still be returned`)
        }
        const share = (total: number, copies: number) => Math.round(total * copies / line.quantity)
        const refundPaise = share(line.netSellingAmountPaise, before + item.quantity) - share(line.netSellingAmountPaise, before)
        const partnerEarningsReversalPaise = share(line.partnerEarningsPaise, before + item.quantity) - share(line.partnerEarningsPaise, before)
        payloads.push({ payload: {
          type: 'InventoryMovement', id: crypto.randomUUID(), fairId: bill.fairId, bookSupplyId: line.bookSupplyId,
          movementType: 'return', quantityDelta: item.quantity, sourceType: 'SalesReturn', sourceId: returnId,
          businessDate: input.businessDate, reason: input.reason, updatedAt: now,
        } })
        if (partnerEarningsReversalPaise !== 0) {
          payloads.push({ payload: {
            type: 'PartnerLedgerEntry', id: crypto.randomUUID(), fairId: bill.fairId, partnerId: line.settlementPartnerId,
            transactionType: 'sale-reversal', signedAmountPaise: -partnerEarningsReversalPaise,
            sourceType: 'SalesReturn', sourceId: returnId, businessDate: input.businessDate, updatedAt: now,
          } })
        }
        return { salesLineId: line.id, bookSupplyId: line.bookSupplyId, quantity: item.quantity, refundPaise, partnerEarningsReversalPaise }
      })
      // A bill paid short: refunds never add up to more than the customer actually paid.
      let refundRoom = bill.netSalePaise - (bill.shortPaidPaise ?? 0)
        - returns.filter((item) => item.billId === bill.id).reduce((sum, item) => sum + item.refundPaise, 0)
      for (const returnLine of returnLines) {
        returnLine.refundPaise = Math.max(0, Math.min(returnLine.refundPaise, refundRoom))
        refundRoom -= returnLine.refundPaise
      }
      const salesReturn: SalesReturn = {
        type: 'SalesReturn', id: returnId, billId: bill.id, fairId: bill.fairId, businessDate: input.businessDate,
        refundMode: input.refundMode, refundPaise: returnLines.reduce((sum, line) => sum + line.refundPaise, 0),
        reason: input.reason.trim(), lines: returnLines, updatedAt: now,
      }
      payloads.push({ payload: salesReturn, id: returnId })
      payloads.push({ payload: {
        type: 'AuditLog', id: crypto.randomUUID(), entityType: 'SalesBill', entityId: bill.id,
        operation: 'sales-return', beforeSnapshot: null, afterSnapshot: salesReturn, reason: salesReturn.reason, createdAt: now,
      } })
      this.repository.requireTransaction()
      await this.repository.putMany(payloads)
      return salesReturn
    })
  }

  async billDetail(billId: string): Promise<BillDetail> {
    const [bills, fairs, lines, payments, returns, audits, books, partners] = await Promise.all([
      this.repository.getAll('SalesBill') as Promise<Extract<EntityEnvelope, { type: 'SalesBill' }>[]>,
      this.repository.getAll('Fair') as Promise<Extract<EntityEnvelope, { type: 'Fair' }>[]>,
      this.repository.getAll('SalesLine') as Promise<Extract<EntityEnvelope, { type: 'SalesLine' }>[]>,
      this.repository.getAll('Payment') as Promise<Extract<EntityEnvelope, { type: 'Payment' }>[]>,
      this.repository.getAll('SalesReturn') as Promise<SalesReturn[]>,
      this.repository.getAll('AuditLog') as Promise<Extract<EntityEnvelope, { type: 'AuditLog' }>[]>,
      this.repository.getAll('Book') as Promise<Extract<EntityEnvelope, { type: 'Book' }>[]>,
      this.repository.getAll('Partner') as Promise<Extract<EntityEnvelope, { type: 'Partner' }>[]>,
    ])
    const bill = bills.find((item) => item.id === billId)
    if (!bill) throw new Error('Bill not found')
    const fair = fairs.find((item) => item.id === bill.fairId)
    const billReturns = returns.filter((item) => item.billId === billId).sort((left, right) => left.updatedAt.localeCompare(right.updatedAt))
    const returned = returnedBySalesLine(billReturns)
    return {
      bill,
      fairName: fair?.name ?? 'Unknown fair',
      fairOpen: fair?.status === 'active',
      lines: lines.filter((line) => line.billId === billId).map((line) => ({
        line,
        title: books.find((book) => book.id === line.bookId)?.title ?? 'Unknown book',
        supplierName: partners.find((partner) => partner.id === line.settlementPartnerId)?.name ?? 'Unknown partner',
        creatorId: books.find((book) => book.id === line.bookId)?.creatorPartnerId,
        creatorName: partners.find((partner) => partner.id === books.find((book) => book.id === line.bookId)?.creatorPartnerId)?.name,
        returnedQuantity: returned[line.id] ?? 0,
      })),
      payments: payments.filter((payment) => payment.billId === billId),
      returns: billReturns,
      audits: audits.filter((audit) => audit.entityId === billId).sort((left, right) => left.createdAt.localeCompare(right.createdAt)),
    }
  }

  /**
   * Keeps a bill number aside while details are missing. The number is taken from the sequence (the next bill skips it),
   * but nothing is sold: stock and money move only when the bill is resumed and saved.
   */
  async parkBill(input: ParkInput): Promise<ParkedBillRecord> {
    const billNumber = input.billNumber.trim()
    if (!billNumber) throw new Error('Enter a bill number')
    return this.repository.transaction(async () => {
      const [fairs, bills, allParked, counters] = await Promise.all([
        this.repository.getAll('Fair') as Promise<Extract<EntityEnvelope, { type: 'Fair' }>[]>,
        this.repository.getAll('SalesBill') as Promise<SalesBillRecord[]>,
        this.repository.getAll('ParkedBill') as Promise<ParkedBillRecord[]>,
        this.repository.getAll('BillBookCounter') as Promise<Extract<EntityEnvelope, { type: 'BillBookCounter' }>[]>,
      ])
      assertFairOpen(fairs, input.fairId)
      const same = (item: { fairId: string; billBookCode: string; billNumber: string }) => item.fairId === input.fairId && item.billBookCode === input.billBookCode && item.billNumber === billNumber
      if (bills.some((bill) => bill.status === 'posted' && same(bill))) throw new Error(`Bill ${billNumber} is already recorded in this bill book`)
      const blocking = allParked.find((item) => item.id !== input.parkedBillId && same(item))
      if (blocking) throw new Error(`Bill ${parkedLabel(blocking)} is already parked`)
      const previous = input.parkedBillId ? allParked.find((item) => item.id === input.parkedBillId) : undefined
      if (input.parkedBillId && !previous) throw new Error('This parked bill was already saved or discarded')
      const now = new Date().toISOString()
      const parked: ParkedBillRecord = {
        type: 'ParkedBill', id: previous?.id ?? crypto.randomUUID(), fairId: input.fairId, billBookCode: input.billBookCode, billNumber,
        businessDate: input.businessDate, note: input.note.trim(), draft: input.draft, createdAt: previous?.createdAt ?? now, updatedAt: now,
      }
      const payloads: Array<{ payload: EntityEnvelope; id?: string }> = [{ payload: parked, id: parked.id }]
      const numeric = Number(billNumber)
      const counter = counters.find((item) => item.fairId === input.fairId && item.billBookCode === input.billBookCode)
      if (Number.isSafeInteger(numeric) && numeric >= 0) {
        const current = counter?.nextNumber ?? await this.nextBillNumber(input.fairId, input.billBookCode)
        if (numeric + 1 > current || !counter) {
          payloads.push({ payload: {
            type: 'BillBookCounter', id: counter?.id ?? `bill-counter:${input.fairId}:${input.billBookCode}`, fairId: input.fairId,
            billBookCode: input.billBookCode, nextNumber: Math.max(current, numeric + 1), updatedAt: now,
          } })
        }
      }
      payloads.push({ payload: {
        type: 'AuditLog', id: crypto.randomUUID(), entityType: 'ParkedBill', entityId: parked.id, operation: previous ? 'parked-updated' : 'parked',
        beforeSnapshot: previous ?? null, afterSnapshot: parked, reason: parked.note, createdAt: now,
      } })
      this.repository.requireTransaction()
      await this.repository.putMany(payloads)
      return parked
    })
  }

  /** Drops a parked bill. Its number is not given back, so the bill book shows a gap there. */
  async discardParked(parkedBillId: string, reason: string) {
    if (!reason.trim()) throw new Error('A reason is required')
    await this.repository.transaction(async () => {
      const parked = (await this.repository.getAll('ParkedBill') as ParkedBillRecord[]).find((item) => item.id === parkedBillId)
      if (!parked) throw new Error('This parked bill was already saved or discarded')
      const now = new Date().toISOString()
      this.repository.requireTransaction()
      await this.repository.applyChanges([toLocalRecord({
        type: 'AuditLog', id: crypto.randomUUID(), entityType: 'ParkedBill', entityId: parked.id, operation: 'parked-discarded',
        beforeSnapshot: parked, afterSnapshot: null, reason: reason.trim(), createdAt: now,
      })], [parked.id])
    })
  }

  /** Marks a bill for someone to check later. Changes no money or stock, so it works on void bills and closed fairs. */
  async flagForReview(billId: string, note: string, kind: 'review' | 'pending' = 'review') {
    await this.setReview(billId, kind === 'pending' ? 'marked-pending' : 'review-flagged', note.trim(), (now) => ({ note: note.trim(), flaggedAt: now, kind }))
  }

  /**
   * Records that the customer paid less than a saved bill's total. The payments shrink (cash first, then
   * online) so the cash check expects only what was received; partners keep their earnings, so the
   * shortfall is the store's loss.
   */
  async recordShortPayment(billId: string, shortPaise: number, reason: string) {
    if (!reason.trim()) throw new Error('A reason is required')
    if (!Number.isSafeInteger(shortPaise) || shortPaise <= 0) throw new Error('Enter the amount the customer paid short')
    await this.repository.transaction(async () => {
      const [bills, fairs, payments, closings, returns] = await Promise.all([
        this.repository.getAll('SalesBill') as Promise<SalesBillRecord[]>,
        this.repository.getAll('Fair') as Promise<Extract<EntityEnvelope, { type: 'Fair' }>[]>,
        this.repository.getAll('Payment') as Promise<Extract<EntityEnvelope, { type: 'Payment' }>[]>,
        this.repository.getAll('DailyClosing') as Promise<Extract<EntityEnvelope, { type: 'DailyClosing' }>[]>,
        this.repository.getAll('SalesReturn') as Promise<SalesReturn[]>,
      ])
      const original = bills.find((item) => item.id === billId)
      if (!original) throw new Error('Bill not found')
      if (original.status !== 'posted') throw new Error('This bill is void')
      if ((original.overPaidPaise ?? 0) > 0) throw new Error('This bill was paid more than its total. Edit the bill to change what was received.')
      assertFairOpen(fairs, original.fairId)
      if (closings.some((item) => item.fairId === original.fairId && item.businessDate === original.businessDate)) {
        throw new Error(`The daily cash check for ${original.businessDate} already counts this bill’s cash. Delete that cash check (Finance → Cash check), record the short payment, then do the cash check again.`)
      }
      const own = payments.filter((payment) => payment.billId === billId)
      const refundedPaise = returns.filter((item) => item.billId === billId).reduce((sum, item) => sum + item.refundPaise, 0)
      const paidPaise = own.reduce((sum, payment) => sum + payment.amountPaise, 0) - refundedPaise
      if (shortPaise > paidPaise) throw new Error(`The short amount can’t be more than the ₹${(paidPaise / 100).toFixed(2)} paid`)
      const isCash = (payment: { paymentMode: string }) => payment.paymentMode === 'cash' || payment.paymentMode === 'split-cash'
      let left = shortPaise
      const changed: Array<{ payload: EntityEnvelope; id?: string }> = []
      const removed: string[] = []
      const now = new Date().toISOString()
      for (const payment of [...own.filter(isCash), ...own.filter((payment) => !isCash(payment))]) {
        if (left === 0) break
        const take = Math.min(left, payment.amountPaise)
        left -= take
        if (take === payment.amountPaise) removed.push(payment.id)
        else changed.push({ payload: { ...payment, amountPaise: payment.amountPaise - take, updatedAt: now }, id: payment.id })
      }
      const bill: SalesBillRecord = { ...original, shortPaidPaise: (original.shortPaidPaise ?? 0) + shortPaise, updatedAt: now }
      changed.push({ payload: bill, id: bill.id })
      changed.push({ payload: { type: 'AuditLog', id: crypto.randomUUID(), entityType: 'SalesBill', entityId: billId, operation: 'short-payment', beforeSnapshot: original, afterSnapshot: bill, reason: reason.trim(), createdAt: now } })
      this.repository.requireTransaction()
      await this.repository.applyChanges(changed.map((item) => toLocalRecord(item.payload, item.id ?? item.payload.id)), removed)
    })
  }

  /**
   * Moves bills to another business date, with their stock movements and partner earnings. Bills that can't move
   * (void, closed fair, a return dated before the new date) are left as they are and listed with the reason. Saved
   * cash checks for the days the bills leave or join are worked out again.
   */
  async changeBillDates(billIds: string[], businessDate: string, reason: string) {
    validateBusinessDate(businessDate)
    if (!reason.trim()) throw new Error('A reason is required')
    return this.repository.transaction(async () => {
      const [bills, fairs, closings, returns, movements, ledger, payments, expenses, settlements] = await Promise.all([
        this.repository.getAll('SalesBill') as Promise<SalesBillRecord[]>,
        this.repository.getAll('Fair') as Promise<Extract<EntityEnvelope, { type: 'Fair' }>[]>,
        this.repository.getAll('DailyClosing') as Promise<Extract<EntityEnvelope, { type: 'DailyClosing' }>[]>,
        this.repository.getAll('SalesReturn') as Promise<SalesReturn[]>,
        this.repository.getAll('InventoryMovement') as Promise<Extract<EntityEnvelope, { type: 'InventoryMovement' }>[]>,
        this.repository.getAll('PartnerLedgerEntry') as Promise<Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[]>,
        this.repository.getAll('Payment') as Promise<Extract<EntityEnvelope, { type: 'Payment' }>[]>,
        this.repository.getAll('Expense') as Promise<Extract<EntityEnvelope, { type: 'Expense' }>[]>,
        this.repository.getAll('PartnerSettlement') as Promise<Extract<EntityEnvelope, { type: 'PartnerSettlement' }>[]>,
      ])
      const now = new Date().toISOString()
      const changes: EntityEnvelope[] = []
      const movedBills = new Map<string, SalesBillRecord>()
      const touchedDays = new Set<string>()
      const skipped: { label: string; why: string }[] = []
      let changed = 0
      for (const id of new Set(billIds)) {
        const original = bills.find((item) => item.id === id)
        if (!original) continue
        const label = `${original.billBookCode} · ${original.billNumber}`
        const fair = fairs.find((item) => item.id === original.fairId)
        const firstReturn = returns.filter((item) => item.billId === id).map((item) => item.businessDate).sort()[0]
        const why = original.businessDate === businessDate ? `already on ${businessDate}`
          : original.status !== 'posted' ? 'it is void'
          : !fair || fair.status === 'closed' ? `${fair?.name ?? 'its fair'} is closed`
          : firstReturn && firstReturn < businessDate ? `it has a return dated ${firstReturn}`
          : ''
        if (why) { skipped.push({ label, why }); continue }
        const bill: SalesBillRecord = { ...original, businessDate, updatedAt: now }
        changes.push(bill)
        movedBills.set(id, bill)
        touchedDays.add(`${original.fairId}|${original.businessDate}`).add(`${original.fairId}|${businessDate}`)
        for (const movement of movements) if (movement.sourceType === 'SalesBill' && movement.sourceId === id) changes.push({ ...movement, businessDate, updatedAt: now })
        for (const entry of ledger) if (entry.sourceType === 'SalesBill' && entry.sourceId === id) changes.push({ ...entry, businessDate, updatedAt: now })
        changes.push({ type: 'AuditLog', id: crypto.randomUUID(), entityType: 'SalesBill', entityId: id, operation: 'date-changed', beforeSnapshot: { businessDate: original.businessDate }, afterSnapshot: { businessDate }, reason: reason.trim(), createdAt: now })
        changed += 1
      }
      const billsAfter = bills.map((item) => movedBills.get(item.id) ?? item)
      for (const closing of closings) {
        if (touchedDays.has(`${closing.fairId}|${closing.businessDate}`)) changes.push(recalculatedClosing(closing, { bills: billsAfter, payments, expenses, settlements, returns }, now))
      }
      this.repository.requireTransaction()
      if (changes.length) await this.repository.applyChanges(changes.map((payload) => toLocalRecord(payload, payload.id)), [])
      return { changed, skipped }
    })
  }

  /**
   * Moves a cash bill's payment to online, or an online bill's to cash (not split bills). A saved cash check for that
   * day is worked out again so it stays right.
   */
  /** Several bills to one payment method; each is changed on its own, and the ones that can't be say why. */
  async switchPaymentModes(billIds: string[], mode: 'cash' | 'online') {
    const bills = await this.repository.getAll('SalesBill') as SalesBillRecord[]
    const skipped: Array<{ label: string; why: string }> = []
    let changed = 0
    for (const id of new Set(billIds)) {
      const bill = bills.find((item) => item.id === id)
      if (!bill) continue
      const label = `${bill.billBookCode} · ${bill.billNumber}`
      try {
        if (await this.switchPaymentMode(id, mode)) changed++
        else skipped.push({ label, why: `already ${mode}` })
      } catch (caught) {
        skipped.push({ label, why: caught instanceof Error ? caught.message : 'not changed' })
      }
    }
    return { changed, skipped }
  }

  /** True when the bill's payment was switched; false when it was already that method. */
  async switchPaymentMode(billId: string, mode: 'cash' | 'online'): Promise<boolean> {
    return this.repository.transaction(async () => {
      const [bills, fairs, payments, closings, expenses, settlements, returns] = await Promise.all([
        this.repository.getAll('SalesBill') as Promise<SalesBillRecord[]>,
        this.repository.getAll('Fair') as Promise<Extract<EntityEnvelope, { type: 'Fair' }>[]>,
        this.repository.getAll('Payment') as Promise<Extract<EntityEnvelope, { type: 'Payment' }>[]>,
        this.repository.getAll('DailyClosing') as Promise<Extract<EntityEnvelope, { type: 'DailyClosing' }>[]>,
        this.repository.getAll('Expense') as Promise<Extract<EntityEnvelope, { type: 'Expense' }>[]>,
        this.repository.getAll('PartnerSettlement') as Promise<Extract<EntityEnvelope, { type: 'PartnerSettlement' }>[]>,
        this.repository.getAll('SalesReturn') as Promise<SalesReturn[]>,
      ])
      const bill = bills.find((item) => item.id === billId)
      if (!bill) throw new Error('Bill not found')
      if (bill.status !== 'posted') throw new Error('This bill is void')
      assertFairOpen(fairs, bill.fairId)
      const own = payments.filter((payment) => payment.billId === billId)
      if (own.some(isCashPayment) && own.some((payment) => !isCashPayment(payment))) throw new Error('This bill was paid by split payment; edit the bill to change it')
      const now = new Date().toISOString()
      const switched = own.filter((payment) => (mode === 'online') === isCashPayment(payment))
        .map((payment) => ({ ...payment, paymentMode: mode, updatedAt: now }))
      if (switched.length === 0) return false
      const updatedPayments = payments.map((payment) => switched.find((item) => item.id === payment.id) ?? payment)
      const changes: EntityEnvelope[] = [...switched,
        { type: 'AuditLog', id: crypto.randomUUID(), entityType: 'SalesBill', entityId: billId, operation: 'payment-switched', beforeSnapshot: own, afterSnapshot: switched, reason: mode === 'online' ? 'Paid online, not cash' : 'Paid in cash, not online', createdAt: now }]
      const closing = closings.find((item) => item.fairId === bill.fairId && item.businessDate === bill.businessDate)
      if (closing) changes.push(recalculatedClosing(closing, { bills, payments: updatedPayments, expenses, settlements, returns }, now))
      this.repository.requireTransaction()
      await this.repository.applyChanges(changes.map((payload) => toLocalRecord(payload, payload.id)), [])
      return true
    })
  }

  /** Clears a bill's flag (reviewed, or completed when it was pending); the note says what was done. */
  async markReviewed(billId: string, note: string) {
    await this.setReview(billId, 'reviewed', note.trim(), () => undefined)
  }

  private async setReview(billId: string, requested: string, reason: string, next: (now: string) => SalesBillRecord['review']) {
    await this.repository.transaction(async () => {
      const bills = await this.repository.getAll('SalesBill') as SalesBillRecord[]
      const original = bills.find((item) => item.id === billId)
      if (!original) throw new Error('Bill not found')
      if (requested === 'reviewed' && !original.review) throw new Error('This bill is not flagged for review')
      const pendingBefore = original.review?.kind === 'pending'
      const operation = requested !== 'reviewed' ? requested : pendingBefore ? 'completed' : 'reviewed'
      if (requested === 'reviewed' && !reason) reason = pendingBefore ? 'Completed' : 'Reviewed'
      const now = new Date().toISOString()
      const { review: _previous, ...rest } = original
      const review = next(now)
      const bill: SalesBillRecord = review ? { ...rest, review, updatedAt: now } : { ...rest, updatedAt: now }
      this.repository.requireTransaction()
      await this.repository.putMany([
        { payload: bill, id: bill.id },
        { payload: { type: 'AuditLog', id: crypto.randomUUID(), entityType: 'SalesBill', entityId: billId, operation, beforeSnapshot: original.review ?? null, afterSnapshot: review ?? null, reason, createdAt: now } },
      ])
    })
  }

  /** Voids a bill. Stock and partner earnings go back to the bill's own fair and business date. */
  async voidSale(billId: string, reason: string) {
    if (!reason.trim()) throw new Error('A reason is required')
    await this.repository.transaction(async () => {
      const [bills, fairs, lines, ledger, returns] = await Promise.all([
        this.repository.getAll('SalesBill') as Promise<Extract<EntityEnvelope, { type: 'SalesBill' }>[]>,
        this.repository.getAll('Fair') as Promise<Extract<EntityEnvelope, { type: 'Fair' }>[]>,
        this.repository.getAll('SalesLine') as Promise<Extract<EntityEnvelope, { type: 'SalesLine' }>[]>,
        this.repository.getAll('PartnerLedgerEntry') as Promise<Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[]>,
        this.repository.getAll('SalesReturn') as Promise<SalesReturn[]>,
      ])
      const original = bills.find((item) => item.id === billId)
      if (!original) throw new Error('Bill not found')
      if (original.status === 'void') throw new Error('Bill is already void')
      // Voiding would give back the returned copies and refund a second time.
      if (returns.some((item) => item.billId === billId)) {
        throw new Error('This bill has returned books, so it cannot be voided. Return the remaining books instead (Bills → Details → Return books).')
      }
      assertFairOpen(fairs, original.fairId)
      const { fairId, businessDate } = original
      const now = new Date().toISOString()
      const bill: Extract<EntityEnvelope, { type: 'SalesBill' }> = { ...original, status: 'void', updatedAt: now }
      const payloads: Array<{ payload: EntityEnvelope; id?: string }> = [{ payload: bill, id: bill.id }]
      for (const line of lines.filter((item) => item.billId === billId)) {
        payloads.push({ payload: {
          type: 'InventoryMovement', id: crypto.randomUUID(), fairId, bookSupplyId: line.bookSupplyId,
          movementType: 'return', quantityDelta: line.quantity, sourceType: 'SalesBillVoid', sourceId: billId,
          businessDate, reason, updatedAt: now,
        } })
      }
      for (const entry of ledger.filter((item) => item.sourceId === billId && item.transactionType === 'sale-earnings')) {
        payloads.push({ payload: {
          type: 'PartnerLedgerEntry', id: crypto.randomUUID(), fairId, partnerId: entry.partnerId,
          transactionType: 'sale-reversal', signedAmountPaise: -entry.signedAmountPaise,
          sourceType: 'SalesBillVoid', sourceId: billId, businessDate, updatedAt: now,
        } })
      }
      payloads.push({ payload: {
        type: 'AuditLog', id: crypto.randomUUID(), entityType: 'SalesBill', entityId: billId,
        operation: 'void', beforeSnapshot: original, afterSnapshot: bill, reason, createdAt: now,
      } })
      this.repository.requireTransaction()
      await this.repository.putMany(payloads)
    })
  }
}
