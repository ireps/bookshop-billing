import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { LocalRepository } from '../src/db/localRepository'
import { BookService, FairService, PartnerService } from '../src/services/masterData'
import { InventoryService } from '../src/services/transactions'
import { matchesSearch } from '../src/domain/search'
import { hashToRoute, routeToHash } from '../src/domain/routes'
import { changeDue } from '../src/domain/cash'
import { describeDifference } from '../src/domain/stockCount'
import { voidReason } from '../src/domain/voidReason'
import type { EntityEnvelope } from '../src/types/domain'

describe('search', () => {
  it('matches every word of the query in any field, ignoring case and accents', () => {
    expect(matchesSearch('', 'Anything')).toBe(true)
    expect(matchesSearch('  ', 'Anything')).toBe(true)
    expect(matchesSearch('tin', 'Tintin in Tibet', 'Hergé')).toBe(true)
    expect(matchesSearch('herge tibet', 'Tintin in Tibet', 'Hergé')).toBe(true)
    expect(matchesSearch('HERGÉ', 'Tintin', 'Herge')).toBe(true)
    expect(matchesSearch('asterix', 'Tintin in Tibet', 'Hergé')).toBe(false)
    expect(matchesSearch('tintin asterix', 'Tintin in Tibet', 'Hergé')).toBe(false)
  })
})

describe('hash routes', () => {
  it('reads screens and the inventory tab from the hash', () => {
    expect(hashToRoute('')).toEqual({ destination: 'home', inventoryTab: 'stock' })
    expect(hashToRoute('#/')).toEqual({ destination: 'home', inventoryTab: 'stock' })
    expect(hashToRoute('#/sales')).toEqual({ destination: 'sales', inventoryTab: 'stock' })
    expect(hashToRoute('#/inventory/count')).toEqual({ destination: 'inventory', inventoryTab: 'count' })
    expect(hashToRoute('#/inventory/postings')).toEqual({ destination: 'inventory', inventoryTab: 'postings' })
    expect(hashToRoute('#/inventory')).toEqual({ destination: 'inventory', inventoryTab: 'stock' })
    expect(hashToRoute('#/finance')).toEqual({ destination: 'finance', inventoryTab: 'stock' })
    expect(hashToRoute('#/nowhere')).toEqual({ destination: 'home', inventoryTab: 'stock' })
  })

  it('writes the hash for a route', () => {
    expect(routeToHash({ destination: 'home', inventoryTab: 'receive' })).toBe('#/')
    expect(routeToHash({ destination: 'partners', inventoryTab: 'count' })).toBe('#/partners')
    expect(routeToHash({ destination: 'inventory', inventoryTab: 'receive' })).toBe('#/inventory/receive')
    expect(routeToHash({ destination: 'inventory', inventoryTab: 'count' })).toBe('#/inventory/count')
  })

  it('gives each partner and book page its own address', () => {
    expect(hashToRoute('#/partners/p-1')).toEqual({ destination: 'partners', inventoryTab: 'stock', partnerId: 'p-1' })
    expect(hashToRoute('#/partners/book/b-1')).toEqual({ destination: 'partners', inventoryTab: 'stock', bookId: 'b-1' })
    expect(routeToHash({ destination: 'partners', inventoryTab: 'stock', partnerId: 'p-1' })).toBe('#/partners/p-1')
    expect(routeToHash({ destination: 'partners', inventoryTab: 'stock', bookId: 'b-1' })).toBe('#/partners/book/b-1')
    expect(routeToHash({ destination: 'sales', inventoryTab: 'stock', partnerId: 'p-1' })).toBe('#/sales')
    // The open section of a page is part of its address.
    expect(hashToRoute('#/partners/p-1/books')).toEqual({ destination: 'partners', inventoryTab: 'stock', partnerId: 'p-1', section: 'books' })
    expect(hashToRoute('#/partners/book/b-1/bills')).toEqual({ destination: 'partners', inventoryTab: 'stock', bookId: 'b-1', section: 'bills' })
    expect(routeToHash({ destination: 'partners', inventoryTab: 'stock', partnerId: 'p-1', section: 'money' })).toBe('#/partners/p-1/money')
    // A damaged address opens the partner list instead of failing.
    expect(hashToRoute('#/partners/%')).toEqual({ destination: 'partners', inventoryTab: 'stock' })
    expect(hashToRoute('#/partners/book/%E0')).toEqual({ destination: 'partners', inventoryTab: 'stock' })
  })
})

describe('cash tendered', () => {
  it('works out the change or the shortfall', () => {
    expect(changeDue(50000, 39600)).toEqual({ changePaise: 10400, shortPaise: 0 })
    expect(changeDue(39600, 39600)).toEqual({ changePaise: 0, shortPaise: 0 })
    expect(changeDue(20000, 39600)).toEqual({ changePaise: 0, shortPaise: 19600 })
  })
})

describe('stock count wording', () => {
  it('describes the difference in plain words', () => {
    expect(describeDifference(3, 5)).toBe('2 fewer than expected')
    expect(describeDifference(6, 5)).toBe('1 more than expected')
    expect(describeDifference(5, 5)).toBe('Matches the expected 5')
  })
})

describe('void reasons', () => {
  it('combines the preset reason with optional details', () => {
    expect(voidReason('Wrong book', '')).toBe('Wrong book')
    expect(voidReason('Duplicate entry', ' same as bill 4 ')).toBe('Duplicate entry: same as bill 4')
    expect(voidReason('Other', 'Price typed wrong')).toBe('Price typed wrong')
    expect(voidReason('Other', '  ')).toBe('')
    expect(voidReason('', 'anything')).toBe('')
  })
})

describe('whole stock count posting', () => {
  const repository = new LocalRepository()
  let fairId: string
  let first: string
  let second: string
  let third: string

  beforeEach(async () => {
    await db.delete()
    await db.open()
    fairId = (await new FairService(repository).create({ name: 'Fair', location: '', startDate: '2026-12-19', endDate: '2026-12-20', status: 'active', defaultDiscountBps: 0, billBooks: ['A'] })).id
    const creatorId = (await new PartnerService(repository).create({ name: 'Creator', partnerType: 'creator', contact: '', notes: '', defaultStoreShareBps: 5000, active: true })).id
    const books = new BookService(repository)
    const ids: string[] = []
    for (const title of ['One', 'Two', 'Three']) {
      const bookId = (await books.createBook({ title, creatorPartnerId: creatorId, isbn: '', edition: '', active: true })).id
      ids.push((await books.createSupply({ bookId, settlementPartnerId: creatorId, mrpPaise: 10000, storeShareBps: 5000, effectiveDate: '2026-01-01', active: true })).id)
    }
    ;[first, second, third] = ids
    await new InventoryService(repository).receive(fairId, '2026-12-19', ids.map((bookSupplyId) => ({ bookSupplyId, quantity: 5 })))
  })

  afterEach(() => db.close())

  it('posts only the counts that differ, in one go', async () => {
    const service = new InventoryService(repository)
    const posted = await service.postCount(fairId, [
      { bookSupplyId: first, countedQuantity: 3 },
      { bookSupplyId: second, countedQuantity: 5 },
      { bookSupplyId: third, countedQuantity: 7 },
    ], 'End of day count', '2026-12-19')

    expect(posted).toBe(2)
    expect(await service.availableStock(fairId)).toEqual({ [first]: 3, [second]: 5, [third]: 7 })
    const counts = (await repository.getAll('InventoryMovement') as Extract<EntityEnvelope, { type: 'InventoryMovement' }>[]).filter((item) => item.sourceType === 'StockCount')
    expect(counts).toHaveLength(2)
    // Each posting stays editable on its own.
    await service.editStockCount(counts.find((item) => item.bookSupplyId === first)!.id, 4, '2026-12-19', 'Recounted')
    expect((await service.availableStock(fairId))[first]).toBe(4)
  })

  it('posts nothing if any count is invalid', async () => {
    const service = new InventoryService(repository)
    await expect(service.postCount(fairId, [
      { bookSupplyId: first, countedQuantity: 3 },
      { bookSupplyId: second, countedQuantity: -1 },
    ], 'Count', '2026-12-19')).rejects.toThrow('non-negative')
    await expect(service.postCount(fairId, [{ bookSupplyId: first, countedQuantity: 3 }], ' ', '2026-12-19')).rejects.toThrow('reason')
    await expect(service.postCount(fairId, [
      { bookSupplyId: first, countedQuantity: 3 }, { bookSupplyId: first, countedQuantity: 2 },
    ], 'Count', '2026-12-19')).rejects.toThrow('once')
    expect((await service.availableStock(fairId))[first]).toBe(5)
  })
})
