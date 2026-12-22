import type { EntityEnvelope } from '../types/domain'
import { LocalRepository, toLocalRecord } from '../db/localRepository'
import { supplyPriceAtDate } from '../domain/pricing'

function auditUpdate(before: EntityEnvelope, after: EntityEnvelope, reason: string): Extract<EntityEnvelope, { type: 'AuditLog' }> {
  return {
    type: 'AuditLog', id: crypto.randomUUID(), entityType: before.type, entityId: before.id,
    operation: `${before.type.toLowerCase()}-edited`, beforeSnapshot: before, afterSnapshot: after,
    reason, createdAt: new Date().toISOString(),
  }
}

function validDate(date: string) {
  const parsedDate = Date.parse(`${date}T00:00:00Z`)
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(parsedDate)
    && new Date(parsedDate).toISOString().slice(0, 10) === date
}

export class FairService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }
  async create(input: Omit<Extract<EntityEnvelope, { type: 'Fair' }>, 'type' | 'id' | 'updatedAt'>) {
    this.validate(input)
    const fair: Extract<EntityEnvelope, { type: 'Fair' }> = {
      type: 'Fair',
      id: crypto.randomUUID(),
      updatedAt: new Date().toISOString(),
      ...input,
    }
    await this.repository.put(fair, fair.id)
    return fair
  }
  async update(fair: Extract<EntityEnvelope, { type: 'Fair' }>, reason = 'Fair details edited') {
    this.validate(fair)
    if (!reason.trim()) throw new Error('A reason for editing the fair is required')
    const previous = (await this.list()).find((item) => item.id === fair.id)
    if (!previous) throw new Error('Fair not found')
    const updated = { ...fair, updatedAt: new Date().toISOString() }
    const audit = auditUpdate(previous, updated, reason)
    await this.repository.applyChanges(
      [updated, audit].map((payload) => toLocalRecord(payload, payload.id)),
      [],
    )
  }
  list() { return this.repository.getAll('Fair') as Promise<Extract<EntityEnvelope, { type: 'Fair' }>[]> }

  private validate(fair: Omit<Extract<EntityEnvelope, { type: 'Fair' }>, 'type' | 'id' | 'updatedAt'> | Extract<EntityEnvelope, { type: 'Fair' }>) {
    if (!fair.name.trim()) throw new Error('Fair name is required')
    if (!fair.billBooks.length || fair.billBooks.some((code) => !code.trim())) throw new Error('A fair must keep at least one bill-book series')
    if (!Number.isSafeInteger(fair.defaultDiscountBps) || fair.defaultDiscountBps < 0 || fair.defaultDiscountBps > 10_000) {
      throw new Error('Default discount must be between 0 and 100 percent')
    }
    if (!validDate(fair.startDate) || !validDate(fair.endDate) || fair.startDate > fair.endDate) throw new Error('Enter a valid fair date range')
  }
}

export class PartnerService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }
  async create(input: Omit<Extract<EntityEnvelope, { type: 'Partner' }>, 'type' | 'id' | 'updatedAt'>) {
    const partner: Extract<EntityEnvelope, { type: 'Partner' }> = {
      type: 'Partner',
      id: crypto.randomUUID(),
      updatedAt: new Date().toISOString(),
      ...input,
    }
    await this.repository.put(partner, partner.id)
    return partner
  }
  async update(partner: Extract<EntityEnvelope, { type: 'Partner' }>, reason = 'Partner details edited') {
    if (!partner.name.trim()) throw new Error('Partner name is required')
    if (!reason.trim()) throw new Error('A reason for editing the partner is required')
    if (!Number.isInteger(partner.defaultStoreShareBps) || partner.defaultStoreShareBps < 0 || partner.defaultStoreShareBps > 10_000) {
      throw new Error('Store share must be between 0 and 10,000 basis points')
    }
    const previous = (await this.list()).find((item) => item.id === partner.id)
    if (!previous) throw new Error('Partner not found')
    const updated = { ...partner, name: partner.name.trim(), updatedAt: new Date().toISOString() }
    const audit = auditUpdate(previous, updated, reason)
    await this.repository.applyChanges(
      [updated, audit].map((payload) => toLocalRecord(payload, payload.id)),
      [],
    )
  }
  list() { return this.repository.getAll('Partner') as Promise<Extract<EntityEnvelope, { type: 'Partner' }>[]> }
}

export class BookService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }
  async createBook(input: Omit<Extract<EntityEnvelope, { type: 'Book' }>, 'type' | 'id' | 'updatedAt'>) {
    const book: Extract<EntityEnvelope, { type: 'Book' }> = {
      type: 'Book',
      id: crypto.randomUUID(),
      updatedAt: new Date().toISOString(),
      ...input,
    }
    await this.repository.put(book, book.id)
    return book
  }
  async updateBook(book: Extract<EntityEnvelope, { type: 'Book' }>, reason = 'Book details edited') {
    if (!book.title.trim() || !book.creatorPartnerId) throw new Error('Book title and creator are required')
    if (!reason.trim()) throw new Error('A reason for editing the book is required')
    const books = await this.repository.getAll('Book') as Extract<EntityEnvelope, { type: 'Book' }>[]
    const previous = books.find((item) => item.id === book.id)
    if (!previous) throw new Error('Book not found')
    const updated = { ...book, title: book.title.trim(), updatedAt: new Date().toISOString() }
    const audit = auditUpdate(previous, updated, reason)
    await this.repository.applyChanges(
      [updated, audit].map((payload) => toLocalRecord(payload, payload.id)),
      [],
    )
  }
  /**
   * Adds a price line for a book from a supplier. If that book and supplier already have a line, the price is added
   * to it from the given date instead, so a price change never makes a second line. Returns the line.
   */
  async createSupply(input: Omit<Supply, 'type' | 'id' | 'updatedAt' | 'storeShareBps'> & { storeShareBps?: number; replaceLaterPrices?: boolean }) {
    const salePricePaise = input.salePricePaise ?? Math.floor(input.mrpPaise * 0.9)
    this.validateSupplyPrices(input.mrpPaise, salePricePaise, input.effectiveDate)
    return this.repository.transaction(() => this.writeSupply(input, salePricePaise))
  }
  private async writeSupply(input: Omit<Supply, 'type' | 'id' | 'updatedAt' | 'storeShareBps'> & { storeShareBps?: number; replaceLaterPrices?: boolean }, salePricePaise: number) {
    const supplies = await this.repository.getAll('BookSupply') as Supply[]
    const existing = supplies.find((item) => item.bookId === input.bookId && item.settlementPartnerId === input.settlementPartnerId)
    this.repository.requireTransaction()
    if (existing) {
      // A new price means the book is being sold again, so the line is active again.
      const updated = { ...withPrice(existing, { effectiveDate: input.effectiveDate, mrpPaise: input.mrpPaise, salePricePaise }, input.replaceLaterPrices), active: true, updatedAt: new Date().toISOString() }
      await this.repository.applyChanges([toLocalRecord(updated, updated.id)], [])
      return updated
    }
    const { storeShareBps: _ignored, replaceLaterPrices: _replace, ...fields } = input
    void _ignored; void _replace
    const supply: Supply = {
      type: 'BookSupply',
      id: crypto.randomUUID(),
      updatedAt: new Date().toISOString(),
      ...fields,
      salePricePaise,
      priceHistory: [{ effectiveDate: input.effectiveDate, mrpPaise: input.mrpPaise, salePricePaise }],
    }
    await this.repository.applyChanges([toLocalRecord(supply, supply.id)], [])
    return supply
  }
  async updateSupply(input: {
    supplyId: string
    bookId: string
    settlementPartnerId: string
    mrpPaise: number
    salePricePaise: number
    /** The date the price applies from. It may be before every earlier price (a backdated change). */
    priceEffectiveDate: string
    active?: boolean
    /** Alert when stock at a fair is at or below this; undefined uses the shop default. */
    lowStockThreshold?: number
    correctionReason?: string
    /** A backdated price replaces the prices after its date, so it applies from that date onwards. */
    replaceLaterPrices?: boolean
    /** A fixed amount per copy for the supplier; null clears it (back to their %); undefined leaves it as it is. */
    partnerFixedPaise?: number | null
  }) {
    const supplies = await this.repository.getAll('BookSupply') as Supply[]
    const supply = supplies.find((item) => item.id === input.supplyId)
    if (!supply) throw new Error('Price line not found')
    if (!input.correctionReason?.trim()) throw new Error('A reason for editing the price line is required')
    this.validateSupplyPrices(input.mrpPaise, input.salePricePaise, input.priceEffectiveDate)
    if (input.partnerFixedPaise != null && (!Number.isSafeInteger(input.partnerFixedPaise) || input.partnerFixedPaise < 0)) throw new Error('The fixed amount must be zero or more')
    if (input.lowStockThreshold !== undefined && (!Number.isInteger(input.lowStockThreshold) || input.lowStockThreshold < 0 || input.lowStockThreshold > 1000)) {
      throw new Error('Low-stock alert must be a whole number from 0 to 1000')
    }
    if ((input.bookId !== supply.bookId || input.settlementPartnerId !== supply.settlementPartnerId)
      && supplies.some((item) => item.id !== supply.id && item.bookId === input.bookId && item.settlementPartnerId === input.settlementPartnerId)) {
      throw new Error('That book already has a price line from this supplier. Merge the two lines instead.')
    }

    const currentPrices = supplyPriceAtDate(supply, input.priceEffectiveDate)
    const laterPrices = input.replaceLaterPrices && historyOf(supply).some((price) => price.effectiveDate > input.priceEffectiveDate)
    const priced = currentPrices.mrpPaise !== input.mrpPaise || currentPrices.salePricePaise !== input.salePricePaise || input.priceEffectiveDate < supply.effectiveDate || laterPrices
      ? withPrice(supply, { effectiveDate: input.priceEffectiveDate, mrpPaise: input.mrpPaise, salePricePaise: input.salePricePaise }, input.replaceLaterPrices)
      : supply
    const updated: Supply = {
      ...priced,
      bookId: input.bookId,
      settlementPartnerId: input.settlementPartnerId,
      active: input.active ?? supply.active,
      lowStockThreshold: input.lowStockThreshold,
      updatedAt: new Date().toISOString(),
    }
    if (updated.lowStockThreshold === undefined) delete updated.lowStockThreshold
    if (input.partnerFixedPaise === null) delete updated.partnerFixedPaise
    else if (input.partnerFixedPaise !== undefined) updated.partnerFixedPaise = input.partnerFixedPaise
    const audit = auditUpdate(supply, updated, input.correctionReason)
    await this.repository.applyChanges(
      [updated, audit].map((payload) => toLocalRecord(payload, payload.id)),
      [],
    )
  }
  /**
   * Merges a duplicate price line into another line for the same book and supplier: its stock movements, sales lines
   * and returns move to the kept line, its prices join the kept line's (the kept line wins on the same date), and the
   * duplicate is erased.
   */
  async mergeSupplies(keepId: string, mergeId: string) {
    if (keepId === mergeId) throw new Error('Choose two different price lines')
    return this.repository.transaction(async () => {
      const [supplies, movements, lines, returns, audits] = await Promise.all([
        this.repository.getAll('BookSupply') as Promise<Supply[]>,
        this.repository.getAll('InventoryMovement') as Promise<Extract<EntityEnvelope, { type: 'InventoryMovement' }>[]>,
        this.repository.getAll('SalesLine') as Promise<Extract<EntityEnvelope, { type: 'SalesLine' }>[]>,
        this.repository.getAll('SalesReturn') as Promise<Extract<EntityEnvelope, { type: 'SalesReturn' }>[]>,
        this.repository.getAll('AuditLog') as Promise<Extract<EntityEnvelope, { type: 'AuditLog' }>[]>,
      ])
      const packs = await (this.repository.getAll('ComboPack') as Promise<Extract<EntityEnvelope, { type: 'ComboPack' }>[]>)
      const keep = supplies.find((item) => item.id === keepId)
      const merge = supplies.find((item) => item.id === mergeId)
      if (!keep || !merge) throw new Error('Price line not found')
      if (keep.bookId !== merge.bookId || keep.settlementPartnerId !== merge.settlementPartnerId) {
        throw new Error('Only lines for the same book and supplier can be merged')
      }
      let merged = keep
      const keptDates = new Set(historyOf(keep).map((price) => price.effectiveDate))
      for (const price of historyOf(merge)) if (!keptDates.has(price.effectiveDate)) merged = withPrice(merged, price)
      merged = { ...merged, active: keep.active || merge.active, updatedAt: new Date().toISOString() }
      if (merged.lowStockThreshold === undefined && merge.lowStockThreshold !== undefined) merged.lowStockThreshold = merge.lowStockThreshold
      if (merged.partnerFixedPaise === undefined && merge.partnerFixedPaise !== undefined) merged.partnerFixedPaise = merge.partnerFixedPaise
      const changed: EntityEnvelope[] = [
        merged,
        ...movements.filter((item) => item.bookSupplyId === mergeId).map((item) => ({ ...item, bookSupplyId: keepId })),
        ...lines.filter((item) => item.bookSupplyId === mergeId).map((item) => ({ ...item, bookSupplyId: keepId })),
        ...returns.filter((item) => item.lines.some((line) => line.bookSupplyId === mergeId))
          .map((item) => ({ ...item, lines: item.lines.map((line) => line.bookSupplyId === mergeId ? { ...line, bookSupplyId: keepId } : line) })),
        ...packs.filter((pack) => pack.items.some((item) => item.bookSupplyId === mergeId))
          .map((pack) => ({ ...pack, items: pack.items.map((item) => item.bookSupplyId === mergeId ? { ...item, bookSupplyId: keepId } : item) })),
      ]
      this.repository.requireTransaction()
      const mergedAudits = audits.filter((audit) => audit.entityId === mergeId).map((audit) => audit.id)
      await this.repository.applyChanges(changed.map((payload) => toLocalRecord(payload, payload.id)), [mergeId, ...mergedAudits])
    })
  }
  /**
   * Merges every set of price lines for the same book and supplier into its oldest line (by first price date).
   * Runs when the app starts, so data from before prices were dated ends up with one line per book and supplier.
   * A line with a different price on a date the kept line already has a price for is left alone (merging would
   * lose one of the prices); Partners → Books & prices still offers to merge it by hand.
   * Returns each merged-away line's id mapped to the line it was merged into.
   */
  async mergeAllDuplicateSupplies() {
    const supplies = await this.repository.getAll('BookSupply') as Supply[]
    const groups = new Map<string, Supply[]>()
    for (const supply of supplies) {
      const key = `${supply.bookId}\u0000${supply.settlementPartnerId}`
      groups.set(key, [...(groups.get(key) ?? []), supply])
    }
    const firstDate = (supply: Supply) => historyOf(supply).map((price) => price.effectiveDate).sort()[0]
    const replaced: Record<string, string> = {}
    for (const group of groups.values()) {
      if (group.length < 2) continue
      const [keep, ...rest] = [...group].sort((a, b) => firstDate(a).localeCompare(firstDate(b)) || a.id.localeCompare(b.id))
      const prices = new Map(historyOf(keep).map((price) => [price.effectiveDate, price]))
      for (const duplicate of rest) {
        const conflicts = historyOf(duplicate).some((price) => {
          const kept = prices.get(price.effectiveDate)
          return kept !== undefined && (kept.mrpPaise !== price.mrpPaise || kept.salePricePaise !== price.salePricePaise)
        })
        if (conflicts) continue
        await this.mergeSupplies(keep.id, duplicate.id)
        for (const price of historyOf(duplicate)) if (!prices.has(price.effectiveDate)) prices.set(price.effectiveDate, price)
        replaced[duplicate.id] = keep.id
      }
    }
    return replaced
  }
  async list() {
    const [books, supplies] = await Promise.all([
      this.repository.getAll('Book'),
      this.repository.getAll('BookSupply'),
    ])
    return {
      books: books as Extract<EntityEnvelope, { type: 'Book' }>[],
      supplies: supplies as Extract<EntityEnvelope, { type: 'BookSupply' }>[],
    }
  }
  private validateSupplyPrices(mrpPaise: number, salePricePaise: number, effectiveDate: string) {
    if (!Number.isSafeInteger(mrpPaise) || mrpPaise < 0 || !Number.isSafeInteger(salePricePaise) || salePricePaise < 0 || salePricePaise > mrpPaise) {
      throw new Error('Sale price must be between zero and MRP')
    }
    const parsedDate = Date.parse(`${effectiveDate}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) || !Number.isFinite(parsedDate) || new Date(parsedDate).toISOString().slice(0, 10) !== effectiveDate) {
      throw new Error('Enter a valid price effective date')
    }
  }
}

type Supply = Extract<EntityEnvelope, { type: 'BookSupply' }>
type Price = { effectiveDate: string; mrpPaise: number; salePricePaise: number }

function historyOf(supply: Supply): Price[] {
  return supply.priceHistory?.length
    ? supply.priceHistory
    : [{ effectiveDate: supply.effectiveDate, mrpPaise: supply.mrpPaise, salePricePaise: supply.salePricePaise ?? Math.floor(supply.mrpPaise * 0.9) }]
}

/**
 * The line with this price added (or replacing one on the same date). The line starts at its earliest price.
 * replaceLater drops the prices after this one, so it applies from its date onwards.
 */
function withPrice(supply: Supply, price: Price, replaceLater = false): Supply {
  const history = historyOf(supply).filter((item) => item.effectiveDate !== price.effectiveDate && !(replaceLater && item.effectiveDate > price.effectiveDate))
  history.push(price)
  history.sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate))
  const latest = history[history.length - 1]
  return { ...supply, priceHistory: history, effectiveDate: history[0].effectiveDate, mrpPaise: latest.mrpPaise, salePricePaise: latest.salePricePaise }
}
