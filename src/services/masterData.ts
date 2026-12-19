import type { EntityEnvelope } from '../types/domain'
import { EncryptedRepository } from '../db/encryptedRepository'

export class FairService {
  private repository: EncryptedRepository
  constructor(repository: EncryptedRepository) { this.repository = repository }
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
  list() { return this.repository.getAll('Fair') as Promise<Extract<EntityEnvelope, { type: 'Fair' }>[]> }
}

export class PartnerService {
  private repository: EncryptedRepository
  constructor(repository: EncryptedRepository) { this.repository = repository }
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
  private repository: EncryptedRepository
  constructor(repository: EncryptedRepository) { this.repository = repository }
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
    const supply: Extract<EntityEnvelope, { type: 'BookSupply' }> = {
      type: 'BookSupply',
      id: crypto.randomUUID(),
      updatedAt: new Date().toISOString(),
      ...input,
    }
    await this.repository.put(supply, supply.id)
    return supply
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
