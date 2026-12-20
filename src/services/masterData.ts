import type { EntityEnvelope } from '../types/domain'
import { LocalRepository } from '../db/localRepository'
import { supplyPriceAtDate } from '../domain/pricing'

export class FairService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }
  async create(input: Omit<Extract<EntityEnvelope, { type: 'Fair' }>, 'type' | 'id' | 'updatedAt'>) {
    const fair: Extract<EntityEnvelope, { type: 'Fair' }> = {
      type: 'Fair',
      id: crypto.randomUUID(),
      updatedAt: new Date().toISOString(),
      ...input,
    }
    await this.repository.put(fair, fair.id)
    return fair
  }
  async update(fair: Extract<EntityEnvelope, { type: 'Fair' }>) {
    if (!fair.billBooks.length || fair.billBooks.some((code) => !code.trim())) throw new Error('A fair must keep at least one bill-book series')
    await this.repository.put({ ...fair, updatedAt: new Date().toISOString() }, fair.id)
  }
  list() { return this.repository.getAll('Fair') as Promise<Extract<EntityEnvelope, { type: 'Fair' }>[]> }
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
  async update(partner: Extract<EntityEnvelope, { type: 'Partner' }>) {
    if (!partner.name.trim()) throw new Error('Partner name is required')
    if (!Number.isInteger(partner.defaultStoreShareBps) || partner.defaultStoreShareBps < 0 || partner.defaultStoreShareBps > 10_000) {
      throw new Error('Store share must be between 0 and 10,000 basis points')
    }
    await this.repository.put({ ...partner, name: partner.name.trim(), updatedAt: new Date().toISOString() }, partner.id)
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
  }) {
    const supplies = await this.repository.getAll('BookSupply') as Extract<EntityEnvelope, { type: 'BookSupply' }>[]
    const supply = supplies.find((item) => item.id === input.supplyId)
    if (!supply) throw new Error('Book supply not found')
    this.validateSupplyPrices(input.mrpPaise, input.salePricePaise, input.storeShareBps, input.priceEffectiveDate)
    if (input.priceEffectiveDate < supply.effectiveDate) throw new Error('Price effective date cannot be before the supply start date')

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
    await this.repository.put({
      ...supply,
      bookId: input.bookId,
      settlementPartnerId: input.settlementPartnerId,
      mrpPaise: latestPrice.mrpPaise,
      salePricePaise: latestPrice.salePricePaise,
      priceHistory: history.sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate)),
      storeShareBps: input.storeShareBps,
      updatedAt: new Date().toISOString(),
    }, supply.id)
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
