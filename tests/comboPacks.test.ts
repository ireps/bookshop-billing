import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { ComboPackService, inactiveBooksInPack } from '../src/services/comboPacks'
import { SalesService } from '../src/services/transactions'
import { DeletionService } from '../src/services/deletion'
import { stockFromMovements } from '../src/services/transactions'
import type { EntityEnvelope } from '../src/types/domain'
import { repository, seedShop, type SeededShop } from './uiSeed'

type Line = Extract<EntityEnvelope, { type: 'SalesLine' }>
let shop: SeededShop
const packs = () => new ComboPackService(repository)
const sales = () => new SalesService(repository)

/** "Duo": Test Book (Creator One, MRP ₹220) and Publisher Book (Publisher Co, MRP ₹300) for ₹400. */
async function duo(overrides: Partial<Parameters<ComboPackService['create']>[0]> = {}) {
  return packs().create({
    name: 'Duo', pricePaise: 40000, active: true,
    items: [
      { bookSupplyId: shop.supplyId, packShareBps: 5000, storeShareBps: 4000 },
      { bookSupplyId: shop.publisherSupplyId, packShareBps: 5000, storeShareBps: 2000 },
    ],
    ...overrides,
  })
}

async function sellPack(comboPackId: string, quantity = 1, billNumber = '90') {
  return sales().saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber, businessDate: '2026-12-20', lines: [], packs: [{ comboPackId, quantity }], paymentMode: 'cash' })
}

async function billLines(billNumber: string) {
  const bill = (await repository.getAll('SalesBill') as Extract<EntityEnvelope, { type: 'SalesBill' }>[]).find((item) => item.billNumber === billNumber)!
  return { bill, lines: (await repository.getAll('SalesLine') as Line[]).filter((line) => line.billId === bill.id) }
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  shop = await seedShop()
})

describe('Combo pack set-up', () => {
  it('saves a pack of books from different creators', async () => {
    const pack = await duo()
    expect((await packs().list()).map((item) => item.name)).toEqual(['Duo'])
    expect(pack.items).toHaveLength(2)
  })

  it('refuses packs whose shares do not add up or are out of range', async () => {
    await expect(duo({ name: ' ' })).rejects.toThrow('Pack name is required')
    await expect(duo({ items: [{ bookSupplyId: shop.supplyId, packShareBps: 10_000, storeShareBps: 4000 }] })).rejects.toThrow('at least two books')
    await expect(duo({ items: [
      { bookSupplyId: shop.supplyId, packShareBps: 6000, storeShareBps: 4000 },
      { bookSupplyId: shop.publisherSupplyId, packShareBps: 5000, storeShareBps: 2000 },
    ] })).rejects.toThrow('must add up to 100%')
    await expect(duo({ items: [
      { bookSupplyId: shop.supplyId, packShareBps: 5000, storeShareBps: 10_001 },
      { bookSupplyId: shop.publisherSupplyId, packShareBps: 5000, storeShareBps: 2000 },
    ] })).rejects.toThrow('OnlyCartoons share must be between 0% and 100%')
    await expect(duo({ pricePaise: 0 })).rejects.toThrow('Pack price must be more than zero')
    await expect(duo({ pricePaise: 52_001 })).rejects.toThrow('cannot be more than the books’ total MRP')
    await expect(duo({ items: [
      { bookSupplyId: shop.supplyId, packShareBps: 5000, storeShareBps: 4000 },
      { bookSupplyId: shop.supplyId, packShareBps: 5000, storeShareBps: 2000 },
    ] })).rejects.toThrow('A book is in the pack twice')
  })

  it('edits a pack with a reason', async () => {
    const pack = await duo()
    await packs().update({ ...pack, pricePaise: 38000 }, 'Fair offer')
    expect((await packs().list())[0].pricePaise).toBe(38000)
    await expect(packs().update({ ...pack, pricePaise: 38000 }, ' ')).rejects.toThrow('A reason for editing the pack is required')
  })
})

describe('Selling a combo pack', () => {
  it('splits the pack price by each book’s share and takes OnlyCartoons’ % of that book’s part', async () => {
    const pack = await duo()
    await sellPack(pack.id)
    const { bill, lines } = await billLines('90')
    expect(bill.netSalePaise).toBe(40000)
    expect(bill.grossMrpPaise).toBe(52000)
    const test = lines.find((line) => line.bookSupplyId === shop.supplyId)!
    const publisher = lines.find((line) => line.bookSupplyId === shop.publisherSupplyId)!
    expect(test).toMatchObject({ comboPackId: pack.id, comboPackName: 'Duo', netSellingAmountPaise: 20000, storeShareEntitlementPaise: 8000, partnerEarningsPaise: 12000, quantity: 1 })
    expect(publisher).toMatchObject({ comboPackId: pack.id, netSellingAmountPaise: 20000, storeShareEntitlementPaise: 4000, partnerEarningsPaise: 16000 })
    const ledger = (await repository.getAll('PartnerLedgerEntry') as Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[]).filter((entry) => entry.sourceId === bill.id)
    expect(ledger.map((entry) => entry.signedAmountPaise).sort()).toEqual([12000, 16000])
  })

  it('takes one copy of each book from the fair’s stock per pack, and adds normal lines to the same bill', async () => {
    const pack = await duo()
    const before = stockFromMovements(await repository.getAll('InventoryMovement') as Extract<EntityEnvelope, { type: 'InventoryMovement' }>[], shop.fairAId)
    await sales().saveSale({
      fairId: shop.fairAId, billBookCode: 'A', billNumber: '91', businessDate: '2026-12-20', paymentMode: 'cash',
      packs: [{ comboPackId: pack.id, quantity: 2 }],
      lines: [{ bookSupplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, bookId: shop.bookId, creatorPartnerId: shop.creatorId, settlementPartnerId: shop.creatorId }],
    })
    const after = stockFromMovements(await repository.getAll('InventoryMovement') as Extract<EntityEnvelope, { type: 'InventoryMovement' }>[], shop.fairAId)
    expect(before[shop.supplyId] - after[shop.supplyId]).toBe(3)
    expect(before[shop.publisherSupplyId] - after[shop.publisherSupplyId]).toBe(2)
    const { bill } = await billLines('91')
    expect(bill.netSalePaise).toBe(80000 + 19800)
  })

  it('refuses a pack when any of its books is out of stock', async () => {
    const pack = await duo()
    await expect(sellPack(pack.id, 6)).rejects.toThrow('Not enough stock')
  })

  it('refuses inactive packs and mixing packs with a typed combo price', async () => {
    const pack = await duo()
    await expect(sales().saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '92', businessDate: '2026-12-20', lines: [], packs: [{ comboPackId: pack.id, quantity: 1 }], comboPricePaise: 30000, paymentMode: 'cash' }))
      .rejects.toThrow('A typed combo price cannot be used with combo packs')
    await packs().update({ ...pack, active: false }, 'Offer ended')
    await expect(sellPack(pack.id)).rejects.toThrow('Duo is inactive')
  })

  it('keeps the price and shares a bill was sold at when the bill is edited after the pack changes', async () => {
    const pack = await duo()
    await sellPack(pack.id)
    await packs().update({ ...pack, pricePaise: 30000, active: false }, 'Cheaper')
    const { bill } = await billLines('90')
    await sales().saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '90', businessDate: '2026-12-20', lines: [], packs: [{ comboPackId: pack.id, quantity: 1 }], paymentMode: 'online', editingBillId: bill.id, correctionReason: 'Paid online' })
    const edited = await billLines('90')
    expect(edited.bill.netSalePaise).toBe(40000)
    expect(edited.lines.find((line) => line.bookSupplyId === shop.supplyId)!.storeShareEntitlementPaise).toBe(8000)
  })

  it('gives an ordinary line added on edit the supplier’s share, not the pack’s', async () => {
    const pack = await duo()
    await sellPack(pack.id)
    const { bill } = await billLines('90')
    await sales().saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '90', businessDate: '2026-12-20', paymentMode: 'cash',
      packs: [{ comboPackId: pack.id, quantity: 1 }], editingBillId: bill.id, correctionReason: 'One more copy',
      lines: [{ bookSupplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, bookId: shop.bookId, creatorPartnerId: shop.creatorId, settlementPartnerId: shop.creatorId }] })
    const ordinary = (await billLines('90')).lines.find((line) => !line.comboPackId)!
    expect(ordinary.storeShareBpsSnapshot).toBe(5000)
  })

  it('lets a pack be made inactive even when a book’s MRP has dropped below the pack price', async () => {
    const pack = await duo()
    const supply = (await repository.getAll('BookSupply') as Extract<EntityEnvelope, { type: 'BookSupply' }>[]).find((item) => item.id === shop.publisherSupplyId)!
    await repository.put({ ...supply, mrpPaise: 10000, salePricePaise: 9000, priceHistory: [{ effectiveDate: '2026-01-01', mrpPaise: 10000, salePricePaise: 9000 }] }, supply.id)
    await packs().update({ ...pack, active: false }, 'Offer ended')
    expect((await packs().list())[0].active).toBe(false)
  })

  it('works out the packs on a saved bill for editing', async () => {
    const pack = await duo()
    await sales().saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '93', businessDate: '2026-12-20', lines: [], packs: [{ comboPackId: pack.id, quantity: 2 }], paymentMode: 'cash' })
    const { lines } = await billLines('93')
    const { packsOnBill } = await import('../src/services/comboPacks')
    expect(packsOnBill(lines)).toEqual({ packs: [{ comboPackId: pack.id, quantity: 2 }], otherLines: [] })
  })
})

describe('Combo packs with an inactive book', () => {
  async function deactivate(type: 'Book' | 'BookSupply', id: string) {
    await new DeletionService(repository).deactivate(type, id)
  }

  it('refuses to sell a pack whose price line or book is inactive, naming the book', async () => {
    const pack = await duo()
    await deactivate('BookSupply', shop.publisherSupplyId)
    await expect(sellPack(pack.id)).rejects.toThrow('Duo has an inactive book: Publisher Book')
  })

  it('refuses a pack whose book (not only its price line) is inactive', async () => {
    const pack = await duo()
    await deactivate('Book', shop.bookId)
    await expect(sellPack(pack.id)).rejects.toThrow('Duo has an inactive book: Test Book')
  })

  it('refuses inactive books when a pack is set up or its books change', async () => {
    await deactivate('BookSupply', shop.publisherSupplyId)
    await expect(duo()).rejects.toThrow('Publisher Book is inactive')
  })

  it('still lets an already sold bill be edited, and the pack be made inactive', async () => {
    const pack = await duo()
    await sellPack(pack.id)
    await deactivate('BookSupply', shop.publisherSupplyId)
    const { bill } = await billLines('90')
    await sales().saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '90', businessDate: '2026-12-20', lines: [], packs: [{ comboPackId: pack.id, quantity: 1 }], paymentMode: 'online', editingBillId: bill.id, correctionReason: 'Paid online' })
    await packs().update({ ...pack, active: false }, 'Book withdrawn')
    expect((await packs().list())[0].active).toBe(false)
  })

  it('lists the inactive books in a pack', async () => {
    const pack = await duo()
    await deactivate('BookSupply', shop.publisherSupplyId)
    const [supplies, books] = await Promise.all([repository.getAll('BookSupply'), repository.getAll('Book')])
    expect(inactiveBooksInPack(pack, supplies as never, books as never)).toEqual(['Publisher Book'])
  })
})

describe('Deleting combo packs', () => {
  it('erases an unused pack, and offers Inactive for a sold one', async () => {
    const unused = await duo({ name: 'Unused' })
    await new DeletionService(repository).erase('ComboPack', unused.id)
    expect(await packs().list()).toHaveLength(0)
    const sold = await duo()
    await sellPack(sold.id)
    const plan = await new DeletionService(repository).plan('ComboPack', sold.id)
    expect(plan.blocked).toMatch(/has been sold/)
    expect(plan.canDeactivate).toBe(true)
    await new DeletionService(repository).deactivate('ComboPack', sold.id)
    expect((await packs().list())[0].active).toBe(false)
  })
})

describe('Book prices inside a pack', () => {
  const priced = (testPrice: number, publisherPrice: number, pricePaise = testPrice + publisherPrice) => packs().create({
    name: 'Priced duo', pricePaise, active: true,
    items: [
      { bookSupplyId: shop.supplyId, packShareBps: 0, storeShareBps: 4000, pricePaise: testPrice },
      { bookSupplyId: shop.publisherSupplyId, packShareBps: 0, storeShareBps: 2000, pricePaise: publisherPrice },
    ],
  })

  it('saves each book’s price in the pack and works out the shares from them', async () => {
    const pack = await priced(15000, 25000)
    expect(pack.pricePaise).toBe(40000)
    expect(pack.items.map((item) => item.pricePaise)).toEqual([15000, 25000])
    expect(pack.items.map((item) => item.packShareBps)).toEqual([3750, 6250])
  })

  it('refuses a pack price that is not the books’ prices added up, and negative book prices', async () => {
    await expect(priced(15000, 25000, 41000)).rejects.toThrow(/add up/)
    await expect(priced(-100, 25000, 24900)).rejects.toThrow(/price/i)
  })

  it('sells each book at exactly its price in the pack', async () => {
    const pack = await priced(13333, 26667)
    await sellPack(pack.id, 3)
    const { bill, lines } = await billLines('90')
    expect(bill.netSalePaise).toBe(120000)
    const byBook = new Map(lines.map((line) => [line.bookSupplyId, line.netSellingAmountPaise]))
    expect(byBook.get(shop.supplyId)).toBe(39999)
    expect(byBook.get(shop.publisherSupplyId)).toBe(80001)
  })

  it('splits a changed price on the bill by the books’ prices in the pack', async () => {
    const pack = await priced(10000, 30000)
    await sales().saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '91', businessDate: '2026-12-20', lines: [], packs: [{ comboPackId: pack.id, quantity: 1, pricePaise: 20000 }], paymentMode: 'cash' })
    const { lines } = await billLines('91')
    const byBook = new Map(lines.map((line) => [line.bookSupplyId, line.netSellingAmountPaise]))
    expect(byBook.get(shop.supplyId)).toBe(5000)
    expect(byBook.get(shop.publisherSupplyId)).toBe(15000)
  })

  it('keeps the exact book amounts when a pack bill is edited without changes', async () => {
    const pack = await priced(13333, 26667)
    await sellPack(pack.id, 1)
    const { bill } = await billLines('90')
    await sales().saveSale({ editingBillId: bill.id, correctionReason: 'Recheck', fairId: shop.fairAId, billBookCode: 'A', billNumber: '90', businessDate: '2026-12-20', lines: [], packs: [{ comboPackId: pack.id, quantity: 1 }], paymentMode: 'cash' })
    const { lines } = await billLines('90')
    const byBook = new Map(lines.map((line) => [line.bookSupplyId, line.netSellingAmountPaise]))
    expect(byBook.get(shop.supplyId)).toBe(13333)
    expect(byBook.get(shop.publisherSupplyId)).toBe(26667)
  })
})

describe('Book prices inside a pack (review fixes)', () => {
  it('refuses a book priced above its own MRP in the pack', async () => {
    await expect(packs().create({ name: 'Odd', pricePaise: 30000, active: true, items: [
      { bookSupplyId: shop.supplyId, packShareBps: 0, storeShareBps: 4000, pricePaise: 25000 },
      { bookSupplyId: shop.publisherSupplyId, packShareBps: 0, storeShareBps: 2000, pricePaise: 5000 },
    ] })).rejects.toThrow(/Test Book.*MRP/)
  })

  it('an older pack can be renamed from the form (with book prices) without the MRP check or its shares changing', async () => {
    const old = await duo()
    // MRP of Test Book drops so the pack price is now above the total MRP.
    const supply = (await repository.getAll('BookSupply') as Extract<EntityEnvelope, { type: 'BookSupply' }>[]).find((item) => item.id === shop.supplyId)!
    await repository.put({ ...supply, priceHistory: [{ effectiveDate: '2026-01-01', mrpPaise: 5000, salePricePaise: 5000 }] } as never, supply.id)
    await packs().update({ ...old, name: 'Duo renamed', items: [
      { bookSupplyId: shop.supplyId, packShareBps: 0, storeShareBps: 4000, pricePaise: 20000 },
      { bookSupplyId: shop.publisherSupplyId, packShareBps: 0, storeShareBps: 2000, pricePaise: 20000 },
    ] }, 'Rename')
    const [saved] = await packs().list()
    expect(saved.name).toBe('Duo renamed')
    expect(saved.items.map((item) => item.packShareBps)).toEqual([5000, 5000])
  })

  it('editing a pack bill to a smaller quantity sells each book at the pack’s own prices', async () => {
    const pack = await packs().create({ name: 'Thirds', pricePaise: 40000, active: true, items: [
      { bookSupplyId: shop.supplyId, packShareBps: 0, storeShareBps: 4000, pricePaise: 13333 },
      { bookSupplyId: shop.publisherSupplyId, packShareBps: 0, storeShareBps: 2000, pricePaise: 26667 },
    ] })
    await sellPack(pack.id, 3)
    const { bill } = await billLines('90')
    await sales().saveSale({ editingBillId: bill.id, correctionReason: 'Fewer', fairId: shop.fairAId, billBookCode: 'A', billNumber: '90', businessDate: '2026-12-20', lines: [], packs: [{ comboPackId: pack.id, quantity: 1 }], paymentMode: 'cash' })
    const byBook = new Map((await billLines('90')).lines.map((line) => [line.bookSupplyId, line.netSellingAmountPaise]))
    expect(byBook.get(shop.supplyId)).toBe(13333)
    expect(byBook.get(shop.publisherSupplyId)).toBe(26667)
  })
})
