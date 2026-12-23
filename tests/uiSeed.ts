import { LocalRepository } from '../src/db/localRepository'
import { BookService, FairService, PartnerService } from '../src/services/masterData'
import { InventoryService, SalesService } from '../src/services/transactions'

export const repository = new LocalRepository()

export interface SeededShop { fairAId: string; fairBId: string; creatorId: string; publisherId: string; bookId: string; publisherBookId: string; supplyId: string; publisherSupplyId: string; oldSupplyId: string }

/** Two open fairs with stock, a creator, a publisher who is also a book's creator, an inactive book, and one bill in each fair (A·11 and A·22). */
export async function seedShop(): Promise<SeededShop> {
  const fairs = new FairService(repository)
  const fairAId = (await fairs.create({ name: 'Fair A', location: '', startDate: '2026-12-19', endDate: '2026-12-31', status: 'active', defaultDiscountBps: 1000, billBooks: ['A'] })).id
  const fairBId = (await fairs.create({ name: 'Fair B', location: '', startDate: '2026-12-19', endDate: '2026-12-31', status: 'active', defaultDiscountBps: 1000, billBooks: ['A'] })).id
  const partners = new PartnerService(repository)
  const creatorId = (await partners.create({ name: 'Creator One', partnerType: 'creator', contact: '', notes: '', defaultStoreShareBps: 5000, active: true })).id
  const publisherId = (await partners.create({ name: 'Publisher Co', partnerType: 'publisher', contact: '', notes: '', defaultStoreShareBps: 3000, active: true })).id
  const books = new BookService(repository)
  const bookId = (await books.createBook({ title: 'Test Book', creatorPartnerId: creatorId, isbn: '', edition: '', active: true })).id
  const oldBookId = (await books.createBook({ title: 'Old Book', creatorPartnerId: creatorId, isbn: '', edition: '', active: false })).id
  const publisherBookId = (await books.createBook({ title: 'Publisher Book', creatorPartnerId: publisherId, isbn: '', edition: '', active: true })).id
  const supplyId = (await books.createSupply({ bookId, settlementPartnerId: creatorId, mrpPaise: 22000, storeShareBps: 5000, effectiveDate: '2026-01-01', active: true })).id
  const oldSupplyId = (await books.createSupply({ bookId: oldBookId, settlementPartnerId: creatorId, mrpPaise: 10000, storeShareBps: 5000, effectiveDate: '2026-01-01', active: true })).id
  const publisherSupplyId = (await books.createSupply({ bookId: publisherBookId, settlementPartnerId: publisherId, mrpPaise: 30000, storeShareBps: 3000, effectiveDate: '2026-01-01', active: true })).id
  const inventory = new InventoryService(repository)
  for (const fairId of [fairAId, fairBId]) {
    await inventory.receive(fairId, '2026-12-19', [supplyId, oldSupplyId, publisherSupplyId].map((bookSupplyId) => ({ bookSupplyId, quantity: 5 })))
  }
  const line = { bookSupplyId: supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000, bookId, creatorPartnerId: creatorId, settlementPartnerId: creatorId }
  await new SalesService(repository).saveSale({ fairId: fairAId, billBookCode: 'A', billNumber: '11', businessDate: '2026-12-19', lines: [line], paymentMode: 'cash' })
  await new SalesService(repository).saveSale({ fairId: fairBId, billBookCode: 'A', billNumber: '22', businessDate: '2026-12-19', lines: [line], paymentMode: 'cash' })
  return { fairAId, fairBId, creatorId, publisherId, bookId, publisherBookId, supplyId, publisherSupplyId, oldSupplyId }
}
