import type { LocalRepository } from '../db/localRepository'
import { toLocalRecord } from '../db/localRepository'
import type { EntityEnvelope } from '../types/domain'

type Of<K extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: K }>

/** What can be erased. StockCount is one posted stock-count line (its InventoryMovement id). */
export type DeletableType =
  | 'SalesBill' | 'SalesReturn' | 'Expense' | 'PartnerSettlement' | 'DailyClosing' | 'InventoryReceipt' | 'StockCount' | 'FairClosing'
  | 'Fair' | 'Partner' | 'Book' | 'BookSupply' | 'ComboPack'

export interface DeletePlan {
  /** The record in words, for the confirmation, e.g. "Bill A · 11 (Fair A, 2026-12-19, ₹198.00)". */
  label: string
  /** What else goes with it, in words. */
  alsoErases: string[]
  /** Why it cannot be erased, if it cannot. */
  blocked?: string
  /** True for partners, books and price lines, which can be made inactive instead. */
  canDeactivate: boolean
}

interface Snapshot {
  fairs: Of<'Fair'>[]; partners: Of<'Partner'>[]; books: Of<'Book'>[]; supplies: Of<'BookSupply'>[]
  bills: Of<'SalesBill'>[]; lines: Of<'SalesLine'>[]; payments: Of<'Payment'>[]; returns: Of<'SalesReturn'>[]
  receipts: Of<'InventoryReceipt'>[]; movements: Of<'InventoryMovement'>[]; ledger: Of<'PartnerLedgerEntry'>[]
  expenses: Of<'Expense'>[]; settlements: Of<'PartnerSettlement'>[]; closings: Of<'DailyClosing'>[]
  fairCloses: Of<'FairClosing'>[]; counters: Of<'BillBookCounter'>[]; audits: Of<'AuditLog'>[]; packs: Of<'ComboPack'>[]; parked: Of<'ParkedBill'>[]
}

interface Erasure { plan: DeletePlan; deleteIds: string[]; updates: EntityEnvelope[] }

const money = (paise: number) => `₹${(paise / 100).toFixed(2)}`
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * Erases records completely, with the records that only exist because of them (a bill's lines, payments, stock
 * movements and partner earnings; a receipt's stock; a fair close's stock moves). Nothing is kept. It refuses when
 * that would leave stock below zero or change a closed fair, and refuses master data that other records use.
 */
export class DeletionService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }

  async plan(type: DeletableType, id: string): Promise<DeletePlan> {
    return describe(type, id, await this.load()).plan
  }

  async erase(type: DeletableType, id: string): Promise<void> {
    await this.repository.transaction(async () => {
      const erasure = describe(type, id, await this.load())
      if (erasure.plan.blocked) throw new Error(erasure.plan.blocked)
      this.repository.requireTransaction()
      await this.repository.applyChanges(erasure.updates.map((payload) => toLocalRecord(payload, payload.id)), erasure.deleteIds)
    })
  }

  /** Marks a partner, book or price line inactive, which hides it from Sales and Receive but keeps its history. */
  async deactivate(type: 'Partner' | 'Book' | 'BookSupply' | 'ComboPack', id: string): Promise<void> {
    await this.repository.transaction(async () => {
      const record = (await this.repository.getAll(type)).find((item) => item.id === id) as Of<'Partner'> | Of<'Book'> | Of<'BookSupply'> | Of<'ComboPack'> | undefined
      if (!record) throw new Error('Record not found')
      this.repository.requireTransaction()
      await this.repository.applyChanges([toLocalRecord({ ...record, active: false, updatedAt: new Date().toISOString() }, id)], [])
    })
  }

  // Not async: returning Dexie's own promise keeps erase() inside its transaction.
  private load(): Promise<Snapshot> {
    const r = this.repository
    const get = <K extends EntityEnvelope['type']>(type: K) => r.getAll(type) as Promise<Of<K>[]>
    return Promise.all([
      get('Fair'), get('Partner'), get('Book'), get('BookSupply'), get('SalesBill'), get('SalesLine'), get('Payment'), get('SalesReturn'),
      get('InventoryReceipt'), get('InventoryMovement'), get('PartnerLedgerEntry'), get('Expense'), get('PartnerSettlement'),
      get('DailyClosing'), get('FairClosing'), get('BillBookCounter'), get('AuditLog'), get('ComboPack'), get('ParkedBill'),
    ]).then(([fairs, partners, books, supplies, bills, lines, payments, returns, receipts, movements, ledger, expenses, settlements, closings, fairCloses, counters, audits, packs, parked]) => ({
      packs, parked, fairs, partners, books, supplies, bills, lines, payments, returns, receipts, movements, ledger, expenses, settlements, closings, fairCloses, counters, audits,
    }))
  }
}

function describe(type: DeletableType, id: string, data: Snapshot): Erasure {
  const fairName = (fairId: string) => data.fairs.find((fair) => fair.id === fairId)?.name ?? 'Unknown fair'
  const partnerName = (partnerId: string | null) => data.partners.find((partner) => partner.id === partnerId)?.name ?? 'Unknown partner'
  const bookTitle = (bookId: string) => data.books.find((book) => book.id === bookId)?.title ?? 'Unknown book'
  const supplyTitle = (supplyId: string) => {
    const supply = data.supplies.find((item) => item.id === supplyId)
    return supply ? `${bookTitle(supply.bookId)} (${partnerName(supply.settlementPartnerId)})` : 'Unknown book'
  }
  const closedFair = (fairId: string) => {
    const fair = data.fairs.find((item) => item.id === fairId)
    return fair?.status === 'closed' ? `${fair.name} is closed. Erase its fair close first (Finance → Fair close), or set it back to Active.` : undefined
  }
  /** The first closed fair among these, as a reason to refuse. */
  const closedAny = (fairIds: string[]) => [...new Set(fairIds)].map(closedFair).find(Boolean)
  /** A saved daily cash check already counts the cash of this day, so erasing would leave it wrong. */
  const cashChecked = (fairId: string, businessDate: string) => data.closings.some((entry) => entry.fairId === fairId && entry.businessDate === businessDate)
    ? `The daily cash check for ${fairName(fairId)} on ${businessDate} already counts this. Delete that cash check first (Finance → Settlements), then this, then do the cash check again.`
    : undefined
  const auditsOf = (ids: Set<string>) => data.audits.filter((audit) => ids.has(audit.entityId)).map((audit) => audit.id)
  const movementsFrom = (sourceIds: Set<string>) => data.movements.filter((movement) => sourceIds.has(movement.sourceId))
  const ledgerFrom = (sourceIds: Set<string>) => data.ledger.filter((entry) => sourceIds.has(entry.sourceId))

  /** Blocks when removing these movements would take any book's stock at a fair below zero. */
  const stockProblem = (removed: Of<'InventoryMovement'>[]) => {
    const removedIds = new Set(removed.map((movement) => movement.id))
    const touched = new Set(removed.map((movement) => `${movement.fairId}|${movement.bookSupplyId}`))
    for (const key of touched) {
      const [fairId, supplyId] = key.split('|')
      const after = data.movements
        .filter((movement) => !removedIds.has(movement.id) && movement.fairId === fairId && movement.bookSupplyId === supplyId)
        .reduce((sum, movement) => sum + movement.quantityDelta, 0)
      if (after < 0) {
        return `Erasing this would take ${supplyTitle(supplyId)} below zero at ${fairName(fairId)} (${after}): those copies were already sold or moved. Erase those first.`
      }
    }
    return undefined
  }

  const result = (label: string, alsoErases: string[], deleteIds: string[], options: { blocked?: string; canDeactivate?: boolean; updates?: EntityEnvelope[] } = {}): Erasure => ({
    plan: { label, alsoErases, blocked: options.blocked, canDeactivate: options.canDeactivate ?? false },
    deleteIds, updates: options.updates ?? [],
  })
  const missing = (): Erasure => result('Record not found', [], [], { blocked: 'This record no longer exists.' })

  switch (type) {
    case 'SalesBill': {
      const bill = data.bills.find((item) => item.id === id)
      if (!bill) return missing()
      const returns = data.returns.filter((item) => item.billId === id)
      const sources = new Set([id, ...returns.map((item) => item.id)])
      const lines = data.lines.filter((item) => item.billId === id)
      const payments = data.payments.filter((item) => item.billId === id)
      const movements = movementsFrom(sources)
      const ledger = ledgerFrom(sources)
      const ids = [id, ...lines.map((item) => item.id), ...payments.map((item) => item.id), ...returns.map((item) => item.id)]
      return result(
        `Bill ${bill.billBookCode} · ${bill.billNumber} (${fairName(bill.fairId)}, ${bill.businessDate}, ${money(bill.netSalePaise)})`,
        [count(lines.length, 'book line', 'book lines'), count(payments.length, 'payment', 'payments'),
          ...(returns.length ? [count(returns.length, 'return', 'returns')] : []),
          'its stock movements (the books go back into stock)', 'its partner earnings'],
        [...ids, ...movements.map((item) => item.id), ...ledger.map((item) => item.id), ...auditsOf(new Set(ids))],
        {
          blocked: closedAny([bill.fairId, ...returns.map((item) => item.fairId), ...movements.map((item) => item.fairId)])
            ?? (payments.some((item) => item.paymentMode === 'cash' || item.paymentMode === 'split-cash') ? cashChecked(bill.fairId, bill.businessDate) : undefined)
            ?? returns.filter((item) => item.refundMode === 'cash').map((item) => cashChecked(item.fairId, item.businessDate)).find(Boolean)
            ?? stockProblem(movements),
        },
      )
    }
    case 'SalesReturn': {
      const item = data.returns.find((entry) => entry.id === id)
      if (!item) return missing()
      const bill = data.bills.find((entry) => entry.id === item.billId)
      const movements = movementsFrom(new Set([id]))
      const ledger = ledgerFrom(new Set([id]))
      return result(
        `Return from bill ${bill ? `${bill.billBookCode} · ${bill.billNumber}` : '(unknown)'} (${item.businessDate}, refund ${money(item.refundPaise)})`,
        ['its stock movements (the books leave stock again)', 'its partner earnings reversal'],
        [id, ...movements.map((entry) => entry.id), ...ledger.map((entry) => entry.id), ...auditsOf(new Set([id]))],
        {
          blocked: closedAny([item.fairId, ...movements.map((entry) => entry.fairId)])
            ?? (item.refundMode === 'cash' ? cashChecked(item.fairId, item.businessDate) : undefined)
            ?? stockProblem(movements),
        },
      )
    }
    case 'Expense': {
      const expense = data.expenses.find((entry) => entry.id === id)
      if (!expense) return missing()
      const ledger = ledgerFrom(new Set([id]))
      return result(
        `Expense ${expense.category || expense.reason} (${fairName(expense.fairId)}, ${expense.businessDate}, ${money(expense.amountPaise)})`,
        ledger.length ? [`the charge to ${partnerName(expense.partnerId)}`] : [],
        [id, ...ledger.map((entry) => entry.id), ...auditsOf(new Set([id]))],
        // An expense a member paid from their own money is not in the cash check.
        { blocked: expense.paymentMode === 'cash' && !expense.paidByPartnerId ? cashChecked(expense.fairId, expense.businessDate) : undefined },
      )
    }
    case 'PartnerSettlement': {
      const settlement = data.settlements.find((entry) => entry.id === id)
      if (!settlement) return missing()
      const ledger = ledgerFrom(new Set([id]))
      return result(
        `Settlement ${settlement.direction === 'paid-to-partner' ? 'paid to' : 'received from'} ${partnerName(settlement.partnerId)} (${settlement.businessDate}, ${money(settlement.amountPaise)})`,
        ['its entry in the partner balance'],
        [id, ...ledger.map((entry) => entry.id), ...auditsOf(new Set([id]))],
        { blocked: settlement.paymentMode === 'cash' ? cashChecked(settlement.fairId, settlement.businessDate) : undefined },
      )
    }
    case 'DailyClosing': {
      const closing = data.closings.find((entry) => entry.id === id)
      if (!closing) return missing()
      return result(`Daily cash check (${fairName(closing.fairId)}, ${closing.businessDate})`, [], [id, ...auditsOf(new Set([id]))])
    }
    case 'InventoryReceipt': {
      const receipt = data.receipts.find((entry) => entry.id === id)
      if (!receipt) return missing()
      const movements = movementsFrom(new Set([id]))
      const copies = movements.reduce((sum, movement) => sum + movement.quantityDelta, 0)
      return result(
        `Stock receipt from ${partnerName(receipt.partnerId)} (${fairName(receipt.fairId)}, ${receipt.businessDate}, ${count(copies, 'copy', 'copies')})`,
        ['the received copies (they leave stock)'],
        [id, ...movements.map((entry) => entry.id), ...auditsOf(new Set([id]))],
        { blocked: closedAny([receipt.fairId, ...movements.map((entry) => entry.fairId)]) ?? stockProblem(movements) },
      )
    }
    case 'StockCount': {
      const movement = data.movements.find((entry) => entry.id === id && entry.sourceType === 'StockCount')
      if (!movement) return missing()
      const delta = movement.quantityDelta
      return result(
        `Stock count of ${supplyTitle(movement.bookSupplyId)} (${fairName(movement.fairId)}, ${movement.businessDate}, ${delta > 0 ? '+' : ''}${delta})`,
        [`the stock change of ${delta > 0 ? '+' : ''}${delta}`],
        [id, `stock-count-audit:${movement.sourceId}`, ...auditsOf(new Set([id]))],
        { blocked: closedFair(movement.fairId) ?? stockProblem([movement]) },
      )
    }
    case 'FairClosing': {
      const close = data.fairCloses.find((entry) => entry.id === id)
      if (!close) return missing()
      const fair = data.fairs.find((entry) => entry.id === close.fairId)
      const nextFairClosed = close.nextFairId ? closedFair(close.nextFairId) : undefined
      // The fair opens again unless another close of it remains.
      const otherClose = data.fairCloses.some((entry) => entry.id !== id && entry.fairId === close.fairId && entry.status === 'closed')
      // Older closes stored their stock moves under the fair's id; those belong to this close when it is the fair's only one.
      const onlyClose = !data.fairCloses.some((entry) => entry.id !== id && entry.fairId === close.fairId)
      const movements = data.movements.filter((movement) => movement.sourceId === id
        || (onlyClose && movement.sourceType === 'FairClose' && movement.sourceId === close.fairId))
      const updates = fair && !otherClose ? [{ ...fair, status: 'active' as const, updatedAt: new Date().toISOString() }] : []
      return result(
        `Fair close of ${fairName(close.fairId)} (${close.businessDate})`,
        ['its returned, carried, damaged and missing stock moves', `${fairName(close.fairId)} opens again`],
        [id, ...movements.map((entry) => entry.id), ...auditsOf(new Set([id]))],
        { blocked: nextFairClosed ?? stockProblem(movements), updates },
      )
    }
    case 'Fair': {
      const fair = data.fairs.find((entry) => entry.id === id)
      if (!fair) return missing()
      const used = [
        data.bills.some((entry) => entry.fairId === id) && 'bills',
        data.receipts.some((entry) => entry.fairId === id) && 'stock receipts',
        data.movements.some((entry) => entry.fairId === id) && 'stock',
        data.expenses.some((entry) => entry.fairId === id) && 'expenses',
        data.settlements.some((entry) => entry.fairId === id) && 'settlements',
        data.closings.some((entry) => entry.fairId === id) && 'daily cash checks',
        data.fairCloses.some((entry) => entry.fairId === id || entry.nextFairId === id) && 'a fair close',
      ].filter(Boolean)
      const counters = data.counters.filter((entry) => entry.fairId === id)
      const parked = data.parked.filter((entry) => entry.fairId === id)
      return result(
        `Fair ${fair.name}`,
        [...(counters.length ? ['its bill book counters'] : []), ...(parked.length ? [`its ${parked.length} parked ${parked.length === 1 ? 'bill' : 'bills'}`] : [])],
        [id, ...counters.map((entry) => entry.id), ...parked.map((entry) => entry.id), ...auditsOf(new Set([id, ...parked.map((entry) => entry.id)]))],
        { blocked: used.length ? `${fair.name} has ${used.join(', ')}. Erase those first, or close the fair instead.` : undefined },
      )
    }
    case 'Partner': {
      const partner = data.partners.find((entry) => entry.id === id)
      if (!partner) return missing()
      const books = data.books.filter((entry) => entry.creatorPartnerId === id).map((entry) => entry.title)
      const used = [
        books.length > 0 && `books (${books.join(', ')})`,
        data.supplies.some((entry) => entry.settlementPartnerId === id) && 'price lines',
        data.receipts.some((entry) => entry.partnerId === id) && 'stock receipts',
        data.ledger.some((entry) => entry.partnerId === id) && 'a partner balance',
        data.expenses.some((entry) => entry.partnerId === id || entry.paidByPartnerId === id) && 'expenses',
        data.settlements.some((entry) => entry.partnerId === id) && 'settlements',
      ].filter(Boolean)
      return result(`Partner ${partner.name}`, [], [id, ...auditsOf(new Set([id]))], {
        blocked: used.length ? `${partner.name} is used by ${used.join(', ')}. Mark the partner Inactive instead.` : undefined,
        canDeactivate: true,
      })
    }
    case 'Book': {
      const book = data.books.find((entry) => entry.id === id)
      if (!book) return missing()
      const used = data.supplies.some((entry) => entry.bookId === id) || data.lines.some((entry) => entry.bookId === id)
      return result(`Book ${book.title}`, [], [id, ...auditsOf(new Set([id]))], {
        blocked: used ? `${book.title} has price lines or sales. Erase unused price lines first, or mark the book Inactive.` : undefined,
        canDeactivate: true,
      })
    }
    case 'BookSupply': {
      const supply = data.supplies.find((entry) => entry.id === id)
      if (!supply) return missing()
      const used = data.movements.some((entry) => entry.bookSupplyId === id) || data.lines.some((entry) => entry.bookSupplyId === id)
      const inPacks = data.packs.filter((pack) => pack.items.some((item) => item.bookSupplyId === id)).map((pack) => pack.name)
      return result(`Price line ${supplyTitle(id)}`, [], [id, ...auditsOf(new Set([id]))], {
        blocked: used ? `${supplyTitle(id)} has stock or sales. Mark the price line Inactive instead.`
          : inPacks.length ? `${supplyTitle(id)} is in the combo pack ${inPacks.join(', ')}. Take it out of the pack first.` : undefined,
        canDeactivate: true,
      })
    }
    case 'ComboPack': {
      const pack = data.packs.find((entry) => entry.id === id)
      if (!pack) return missing()
      const sold = data.lines.some((entry) => entry.comboPackId === id)
      return result(`Combo pack ${pack.name}`, [], [id, ...auditsOf(new Set([id]))], {
        blocked: sold ? `${pack.name} has been sold, so past bills need it. Mark the pack Inactive instead.` : undefined,
        canDeactivate: true,
      })
    }
  }
}
