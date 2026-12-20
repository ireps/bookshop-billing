import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { LocalRepository } from '../src/db/localRepository'
import { BookService, FairService, PartnerService } from '../src/services/masterData'
import { InventoryService, SalesService } from '../src/services/transactions'
import type { EntityEnvelope } from '../src/types/domain'

describe('sales and inventory services', () => {
  const repository = new LocalRepository()
  let fairId: string
  let creatorId: string
  let supplyId: string
  let bookId: string

  beforeEach(async () => {
    await db.delete()
    await db.open()
    const fair = await new FairService(repository).create({
      name: 'Test Fair', location: 'Local', startDate: '2026-12-19', endDate: '2026-12-20',
      status: 'active', defaultDiscountBps: 1000, billBooks: ['A', 'B'],
    })
    fairId = fair.id
    const creator = await new PartnerService(repository).create({
      name: 'Creator', partnerType: 'creator', contact: '', notes: '',
      defaultStoreShareBps: 5000, active: true,
    })
    creatorId = creator.id
    const book = await new BookService(repository).createBook({
      title: 'Test Book', creatorPartnerId: creator.id, isbn: '', edition: '', active: true,
    })
    bookId = book.id
    const supply = await new BookService(repository).createSupply({
      bookId: book.id, settlementPartnerId: creator.id, mrpPaise: 22000,
      storeShareBps: 5000, effectiveDate: '2026-12-19', active: true,
    })
    supplyId = supply.id
    await new InventoryService(repository).receive(fairId, '2026-12-19', [{ bookSupplyId: supply.id, quantity: 5 }])
  })

  afterEach(() => db.close())

  it('defaults new supply sale price to 10 percent below MRP', async () => {
    const supplies = await repository.getAll('BookSupply') as Extract<EntityEnvelope, { type: 'BookSupply' }>[]
    expect(supplies.find((supply) => supply.id === supplyId)?.salePricePaise).toBe(19800)
  })

  it('creates supplies with a backdated effective date and initial price history', async () => {
    const supply = await new BookService(repository).createSupply({
      bookId, settlementPartnerId: creatorId, mrpPaise: 24000, salePricePaise: 21600,
      storeShareBps: 5000, effectiveDate: '2026-12-10', active: true,
    })

    expect(supply.effectiveDate).toBe('2026-12-10')
    expect(supply.priceHistory).toEqual([
      { effectiveDate: '2026-12-10', mrpPaise: 24000, salePricePaise: 21600 },
    ])
  })

  it('updates partner details without changing its identity', async () => {
    const partners = await new PartnerService(repository).list()
    const creator = partners.find((partner) => partner.id === creatorId)!
    await new PartnerService(repository).update({
      ...creator, name: 'Updated Creator', contact: 'creator@example.test', notes: 'Updated details',
      defaultStoreShareBps: 6000,
    })

    const updated = (await new PartnerService(repository).list()).find((partner) => partner.id === creatorId)
    expect(updated).toMatchObject({
      id: creatorId, name: 'Updated Creator', contact: 'creator@example.test',
      notes: 'Updated details', defaultStoreShareBps: 6000,
    })
  })

  it('edits supply details and keeps price changes date-effective', async () => {
    const service = new BookService(repository)
    await service.updateSupply({
      supplyId, bookId, settlementPartnerId: creatorId,
      mrpPaise: 25000, salePricePaise: 23000, storeShareBps: 6000,
      priceEffectiveDate: '2026-12-20',
    })

    const supplies = await repository.getAll('BookSupply') as Extract<EntityEnvelope, { type: 'BookSupply' }>[]
    const supply = supplies.find((item) => item.id === supplyId)!
    expect(supply.priceHistory).toEqual([
      { effectiveDate: '2026-12-19', mrpPaise: 22000, salePricePaise: 19800 },
      { effectiveDate: '2026-12-20', mrpPaise: 25000, salePricePaise: 23000 },
    ])
    expect(supply.mrpPaise).toBe(25000)
    expect(supply.salePricePaise).toBe(23000)
    expect(supply.storeShareBps).toBe(6000)
  })

  it('keeps bill-book counters independent', async () => {
    const sales = new SalesService(repository)
    expect(await sales.nextBillNumber(fairId, 'A')).toBe(1)
    expect(await sales.nextBillNumber(fairId, 'B')).toBe(1)
    await sales.saveSale({
      fairId, billBookCode: 'A', billNumber: '1', businessDate: '2026-12-19',
      lines: [{ bookSupplyId: supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000, bookId, creatorPartnerId: creatorId, settlementPartnerId: creatorId }],
      paymentMode: 'cash',
    })
    expect(await sales.nextBillNumber(fairId, 'A')).toBe(2)
    expect(await sales.nextBillNumber(fairId, 'B')).toBe(1)
  })

  it('edits a bill in place and recalculates stock, payments and partner earnings', async () => {
    const sales = new SalesService(repository)
    const original = await sales.saveSale({
      fairId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-19',
      lines: [{ bookSupplyId: supplyId, quantity: 2, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000, bookId, creatorPartnerId: creatorId, settlementPartnerId: creatorId }],
      paymentMode: 'cash',
    })
    expect((await new InventoryService(repository).availableStock(fairId))[supplyId]).toBe(3)

    await sales.saveSale({
      fairId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-19',
      lines: [{ bookSupplyId: supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000, bookId, creatorPartnerId: creatorId, settlementPartnerId: creatorId }],
      paymentMode: 'cash',
      editingBillId: original.id,
    })

    expect((await new InventoryService(repository).availableStock(fairId))[supplyId]).toBe(4)
    const bills = await repository.getAll('SalesBill') as Extract<EntityEnvelope, { type: 'SalesBill' }>[]
    expect(bills).toHaveLength(1)
    expect(bills[0].netSalePaise).toBe(19800)
    const payments = (await repository.getAll('Payment') as Extract<EntityEnvelope, { type: 'Payment' }>[]).filter((payment) => payment.billId === original.id)
    expect(payments).toHaveLength(1)
    expect(payments[0].amountPaise).toBe(19800)
    const savedLines = await repository.getAll('SalesLine') as Extract<EntityEnvelope, { type: 'SalesLine' }>[]
    expect(savedLines[0].saleUnitPaise).toBe(19800)
    const earnings = (await repository.getAll('PartnerLedgerEntry') as Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[]).filter((entry) => entry.sourceId === original.id)
    expect(earnings).toHaveLength(1)
    expect(earnings[0].signedAmountPaise).toBe(8800)
  })

  it('rejects invalid custom bill totals without persisting financial records', async () => {
    const sales = new SalesService(repository)
    await expect(sales.saveSale({
      fairId, billBookCode: 'A', billNumber: '13', businessDate: '2026-12-19',
      lines: [{ bookSupplyId: supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000, bookId, creatorPartnerId: creatorId, settlementPartnerId: creatorId }],
      comboPricePaise: Number.NaN, paymentMode: 'cash',
    })).rejects.toThrow('Invalid selling amount')
    expect(await repository.getAll('SalesBill')).toHaveLength(0)
  })
})

describe('IndexedDB v2 to v3 migration', () => {
  afterEach(() => db.close())

  it('sets default sale prices and initializes counters from existing bills', async () => {
    await db.delete()
    const repository = new LocalRepository()
    const oldDb = new Dexie('OnlyCartoonsBookshop')
    oldDb.version(1).stores({ vaultMetadata: 'vaultId', encryptedRecords: 'id, keyVersion, updatedAt' })
    oldDb.version(2).stores({ vaultMetadata: null, encryptedRecords: null, records: 'id, type, updatedAt' })
    await oldDb.open()
    const records = oldDb.table('records')
    const oldSupply = {
      type: 'BookSupply', id: 'supply-old', bookId: 'book', settlementPartnerId: 'creator',
      mrpPaise: 10000, storeShareBps: 5000, effectiveDate: '2026-12-19', active: true,
      updatedAt: '2026-12-19T00:00:00.000Z',
    }
    const bill = {
      type: 'SalesBill', id: 'bill-old', fairId: 'fair-old', billBookCode: 'B', billNumber: '24',
      businessDate: '2026-12-19', enteredAt: '2026-12-19T00:00:00.000Z', grossMrpPaise: 10000,
      discountPaise: 1000, netSalePaise: 9000, status: 'posted', updatedAt: '2026-12-19T00:00:00.000Z',
    }
    await records.bulkPut([
      { id: 'legacy-supply-record', type: 'BookSupply', updatedAt: oldSupply.updatedAt, payload: oldSupply },
      { id: 'legacy-bill-record', type: 'SalesBill', updatedAt: bill.updatedAt, payload: bill },
    ])
    oldDb.close()

    await db.open()
    const supplies = await repository.getAll('BookSupply') as Extract<EntityEnvelope, { type: 'BookSupply' }>[]
    expect(supplies).toHaveLength(1)
    expect(supplies[0].id).toBe('supply-old')
    expect(supplies[0].salePricePaise).toBe(9000)
    const counters = await repository.getAll('BillBookCounter') as Extract<EntityEnvelope, { type: 'BillBookCounter' }>[]
    expect(counters).toHaveLength(1)
    expect(counters[0].nextNumber).toBe(25)
  })
})
