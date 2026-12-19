import type { EntityEnvelope } from '../types/domain'
import { LocalRepository } from '../db/localRepository'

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
    if (!Number.isSafeInteger(input.mrpPaise) || input.mrpPaise < 0 || !Number.isSafeInteger(salePricePaise) || salePricePaise < 0 || salePricePaise > input.mrpPaise) {
      throw new Error('Sale price must be between zero and MRP')
    }
    const supply: Extract<EntityEnvelope, { type: 'BookSupply' }> = {
      type: 'BookSupply',
      id: crypto.randomUUID(),
      updatedAt: new Date().toISOString(),
      ...input,
      salePricePaise,
    }
    await this.repository.put(supply, supply.id)
    return supply
  }
  async updateSupplyPrice(supplyId: string, salePricePaise: number) {
    const supplies = await this.repository.getAll('BookSupply') as Extract<EntityEnvelope, { type: 'BookSupply' }>[]
    const supply = supplies.find((item) => item.id === supplyId)
    if (!supply) throw new Error('Book supply not found')
    if (!Number.isSafeInteger(salePricePaise) || salePricePaise < 0 || salePricePaise > supply.mrpPaise) throw new Error('Sale price must be between zero and MRP')
    supply.salePricePaise = salePricePaise
    supply.updatedAt = new Date().toISOString()
    await this.repository.put(supply, supply.id)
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
}
