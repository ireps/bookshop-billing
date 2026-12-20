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
  async createSupply(input: Omit<Extract<EntityEnvelope, { type: 'BookSupply' }>, 'type' | 'id' | 'updatedAt'>) {
    const salePricePaise = input.salePricePaise ?? Math.floor(input.mrpPaise * 0.9)
    this.validateSupplyPrices(input.mrpPaise, salePricePaise, input.storeShareBps, input.effectiveDate)
    const supply: Extract<EntityEnvelope, { type: 'BookSupply' }> = {
      type: 'BookSupply',
      id: crypto.randomUUID(),
      updatedAt: new Date().toISOString(),
      ...input,
      salePricePaise,
      priceHistory: [{ effectiveDate: input.effectiveDate, mrpPaise: input.mrpPaise, salePricePaise }],
    }
    await this.repository.put(supply, supply.id)
    return supply
  }
  async updateSupply(input: {
    supplyId: string
    bookId: string
    settlementPartnerId: string
    mrpPaise: number
    salePricePaise: number
    storeShareBps: number
    priceEffectiveDate: string
    active?: boolean
    /** Alert when stock at a fair is at or below this; undefined uses the shop default. */
    lowStockThreshold?: number
    correctionReason?: string
  }) {
    const supplies = await this.repository.getAll('BookSupply') as Extract<EntityEnvelope, { type: 'BookSupply' }>[]
    const supply = supplies.find((item) => item.id === input.supplyId)
    if (!supply) throw new Error('Book supply not found')
    if (!input.correctionReason?.trim()) throw new Error('A reason for editing the supply is required')
    this.validateSupplyPrices(input.mrpPaise, input.salePricePaise, input.storeShareBps, input.priceEffectiveDate)
    if (input.priceEffectiveDate < supply.effectiveDate) throw new Error('Price effective date cannot be before the supply start date')
    if (input.lowStockThreshold !== undefined && (!Number.isInteger(input.lowStockThreshold) || input.lowStockThreshold < 0 || input.lowStockThreshold > 1000)) {
      throw new Error('Low-stock alert must be a whole number from 0 to 1000')
    }

    const currentPrices = supplyPriceAtDate(supply, input.priceEffectiveDate)
    const history = supply.priceHistory?.length
      ? [...supply.priceHistory]
      : [{ effectiveDate: supply.effectiveDate, mrpPaise: supply.mrpPaise, salePricePaise: supply.salePricePaise ?? Math.floor(supply.mrpPaise * 0.9) }]
    if (currentPrices.mrpPaise !== input.mrpPaise || currentPrices.salePricePaise !== input.salePricePaise) {
      const existing = history.findIndex((price) => price.effectiveDate === input.priceEffectiveDate)
      const price = { effectiveDate: input.priceEffectiveDate, mrpPaise: input.mrpPaise, salePricePaise: input.salePricePaise }
      if (existing < 0) history.push(price)
      else history[existing] = price
    }

    const latestPrice = [...history].sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0]
    const updated = {
      ...supply,
      bookId: input.bookId,
      settlementPartnerId: input.settlementPartnerId,
      mrpPaise: latestPrice.mrpPaise,
      salePricePaise: latestPrice.salePricePaise,
      priceHistory: history.sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate)),
      storeShareBps: input.storeShareBps,
      active: input.active ?? supply.active,
      lowStockThreshold: input.lowStockThreshold,
      updatedAt: new Date().toISOString(),
    }
    if (updated.lowStockThreshold === undefined) delete updated.lowStockThreshold
    const audit = auditUpdate(supply, updated, input.correctionReason)
    await this.repository.applyChanges(
      [updated, audit].map((payload) => toLocalRecord(payload, payload.id)),
      [],
    )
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
  private validateSupplyPrices(mrpPaise: number, salePricePaise: number, storeShareBps: number, effectiveDate: string) {
    if (!Number.isSafeInteger(mrpPaise) || mrpPaise < 0 || !Number.isSafeInteger(salePricePaise) || salePricePaise < 0 || salePricePaise > mrpPaise) {
      throw new Error('Sale price must be between zero and MRP')
    }
    if (!Number.isInteger(storeShareBps) || storeShareBps < 0 || storeShareBps > 10_000) throw new Error('Store share must be between 0 and 10,000 basis points')
    const parsedDate = Date.parse(`${effectiveDate}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) || !Number.isFinite(parsedDate) || new Date(parsedDate).toISOString().slice(0, 10) !== effectiveDate) {
      throw new Error('Enter a valid price effective date')
    }
  }
}
