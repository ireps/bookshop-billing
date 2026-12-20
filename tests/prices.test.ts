import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { BookService, PartnerService } from '../src/services/masterData'
import { InventoryService, SalesService } from '../src/services/transactions'
import { supplyPriceAtDate } from '../src/domain/pricing'
import type { EntityEnvelope } from '../src/types/domain'
import { repository, seedShop, type SeededShop } from './uiSeed'

type Supply = Extract<EntityEnvelope, { type: 'BookSupply' }>
type SalesLine = Extract<EntityEnvelope, { type: 'SalesLine' }>

let shop: SeededShop
const books = () => new BookService(repository)
const supplies = async () => await repository.getAll('BookSupply') as Supply[]
const supply = async (id: string) => (await supplies()).find((item) => item.id === id)!

beforeEach(async () => {
  await db.delete()
  await db.open()
  shop = await seedShop()
})

describe('Prices', () => {
  it('accepts a backdated price change and uses it for sales on and after that date', async () => {
    await books().updateSupply({
      supplyId: shop.supplyId, bookId: shop.bookId, settlementPartnerId: shop.creatorId,
      mrpPaise: 18000, salePricePaise: 16000, priceEffectiveDate: '2025-06-01', correctionReason: 'Old price from last year',
    })
    const updated = await supply(shop.supplyId)
    expect(updated.effectiveDate).toBe('2025-06-01')
    expect(supplyPriceAtDate(updated, '2025-07-01')).toMatchObject({ mrpPaise: 18000, salePricePaise: 16000 })
    // The later price still applies from its own date.
    expect(supplyPriceAtDate(updated, '2026-02-01').mrpPaise).toBe(22000)
  })

  it('adds a new price to the existing line instead of making a second line for the same book and supplier', async () => {
    const before = (await supplies()).length
    const result = await books().createSupply({ bookId: shop.bookId, settlementPartnerId: shop.creatorId, mrpPaise: 25000, effectiveDate: '2027-01-01', active: true })
    expect(result.id).toBe(shop.supplyId)
    expect((await supplies()).length).toBe(before)
    const updated = await supply(shop.supplyId)
    expect(supplyPriceAtDate(updated, '2027-01-02')).toMatchObject({ mrpPaise: 25000, salePricePaise: 22500 })
    expect(supplyPriceAtDate(updated, '2026-12-31').mrpPaise).toBe(22000)
  })

  it('saves a price line without an OnlyCartoons share', async () => {
    const creator = await new PartnerService(repository).create({ name: 'New Artist', partnerType: 'creator', contact: '', notes: '', defaultStoreShareBps: 4000, active: true })
    const book = await books().createBook({ title: 'New Book', creatorPartnerId: creator.id, isbn: '', edition: '', active: true })
    const created = await books().createSupply({ bookId: book.id, settlementPartnerId: creator.id, mrpPaise: 10000, effectiveDate: '2026-01-01', active: true })
    expect((await supply(created.id)).storeShareBps).toBeUndefined()
  })
})

describe('OnlyCartoons share comes from the partner', () => {
  const sale = (billNumber: string, extra: Partial<Parameters<SalesService['saveSale']>[0]> = {}) => ({
    fairId: shop.fairAId, billBookCode: 'A', billNumber, businessDate: '2026-12-20', paymentMode: 'cash' as const,
    lines: [{ bookSupplyId: shop.publisherSupplyId, quantity: 1, mrpUnitPaise: 30000, saleUnitPaise: 27000, bookId: '', creatorPartnerId: '', settlementPartnerId: '' }],
    ...extra,
  })

  it('uses the settlement partner\'s default share for a new bill', async () => {
    const bill = await new SalesService(repository).saveSale(sale('40'))
    const line = (await repository.getAll('SalesLine') as SalesLine[]).find((item) => item.billId === bill.id)!
    expect(line.storeShareBpsSnapshot).toBe(3000)
    expect(line.storeShareEntitlementPaise).toBe(9000)
  })

  it('keeps the share the bill was sold at when the bill is edited after the partner\'s share changed', async () => {
    const sales = new SalesService(repository)
    const bill = await sales.saveSale(sale('41'))
    const partners = new PartnerService(repository)
    const publisher = (await repository.getAll('Partner') as Extract<EntityEnvelope, { type: 'Partner' }>[]).find((item) => item.name === 'Publisher Co')!
    await partners.update({ ...publisher, defaultStoreShareBps: 6000 }, 'New agreement')
    await sales.saveSale(sale('41', { editingBillId: bill.id, correctionReason: 'Fixing payment' }))
    const line = (await repository.getAll('SalesLine') as SalesLine[]).find((item) => item.billId === bill.id)!
    expect(line.storeShareBpsSnapshot).toBe(3000)
    const fresh = await sales.saveSale(sale('42'))
    expect((await repository.getAll('SalesLine') as SalesLine[]).find((item) => item.billId === fresh.id)!.storeShareBpsSnapshot).toBe(6000)
  })
})

describe('Merging price lines', () => {
  async function duplicateLine() {
    // Lines made before this change could repeat a book and supplier; write one directly.
    const duplicate: Supply = {
      type: 'BookSupply', id: 'dup', bookId: shop.bookId, settlementPartnerId: shop.creatorId, mrpPaise: 24000, salePricePaise: 21600,
      priceHistory: [{ effectiveDate: '2026-12-01', mrpPaise: 24000, salePricePaise: 21600 }], effectiveDate: '2026-12-01', active: true, updatedAt: '',
    }
    await repository.put(duplicate, duplicate.id)
    await new InventoryService(repository).receive(shop.fairAId, '2026-12-19', [{ bookSupplyId: 'dup', quantity: 3 }])
    await new SalesService(repository).saveSale({
      fairId: shop.fairAId, billBookCode: 'A', billNumber: '50', businessDate: '2026-12-20', paymentMode: 'cash',
      lines: [{ bookSupplyId: 'dup', quantity: 1, mrpUnitPaise: 24000, saleUnitPaise: 21600, bookId: shop.bookId, creatorPartnerId: shop.creatorId, settlementPartnerId: shop.creatorId }],
    })
  }

  it('moves stock, sales and prices onto the kept line and removes the other', async () => {
    await duplicateLine()
    const inventory = new InventoryService(repository)
    const before = await inventory.availableStock(shop.fairAId)
    await books().mergeSupplies(shop.supplyId, 'dup')
    expect((await supplies()).some((item) => item.id === 'dup')).toBe(false)
    const after = await inventory.availableStock(shop.fairAId)
    expect(after[shop.supplyId]).toBe(before[shop.supplyId] + before.dup)
    expect((await repository.getAll('SalesLine') as SalesLine[]).some((line) => line.bookSupplyId === 'dup')).toBe(false)
    const kept = await supply(shop.supplyId)
    expect(supplyPriceAtDate(kept, '2026-11-30').mrpPaise).toBe(22000)
    expect(supplyPriceAtDate(kept, '2026-12-02').mrpPaise).toBe(24000)
  })

  it('only merges lines for the same book and supplier', async () => {
    await expect(books().mergeSupplies(shop.supplyId, shop.publisherSupplyId)).rejects.toThrow('same book and supplier')
  })
})

describe('Prices: review fixes', () => {
  it('makes an inactive line active again when a new price is added to it', async () => {
    const line = await supply(shop.oldSupplyId)
    await repository.put({ ...line, active: false }, line.id)
    const oldBook = line.bookId
    await books().createSupply({ bookId: oldBook, settlementPartnerId: shop.creatorId, mrpPaise: 12000, effectiveDate: '2027-01-01', active: true })
    expect((await supply(shop.oldSupplyId)).active).toBe(true)
  })

  it('keeps the merged line\'s low-stock level and erases its edit history', async () => {
    const duplicate: Supply = {
      type: 'BookSupply', id: 'dup2', bookId: shop.bookId, settlementPartnerId: shop.creatorId, mrpPaise: 24000, salePricePaise: 21600,
      priceHistory: [{ effectiveDate: '2026-12-01', mrpPaise: 24000, salePricePaise: 21600 }], effectiveDate: '2026-12-01', active: true, lowStockThreshold: 7, updatedAt: '',
    }
    await repository.put(duplicate, duplicate.id)
    await repository.put({ type: 'AuditLog', id: 'audit-dup2', entityType: 'BookSupply', entityId: 'dup2', operation: 'update', beforeSnapshot: null, afterSnapshot: null, reason: 'x', createdAt: '' }, 'audit-dup2')
    await books().mergeSupplies(shop.supplyId, 'dup2')
    expect((await supply(shop.supplyId)).lowStockThreshold).toBe(7)
    expect((await repository.getAll('AuditLog')).some((item) => item.id === 'audit-dup2')).toBe(false)
  })
})
