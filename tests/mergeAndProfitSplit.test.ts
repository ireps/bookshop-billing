import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { LocalRepository } from '../src/db/localRepository'
import { BookService, PartnerService } from '../src/services/masterData'
import { ExpenseService, FinancialService } from '../src/services/finance'
import { InventoryService, SalesService, stockFromMovements } from '../src/services/transactions'
import { ComboPackService } from '../src/services/comboPacks'
import type { EntityEnvelope } from '../src/types/domain'
import { seedShop, type SeededShop } from './uiSeed'

type Rec<K extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: K }>
const repository = new LocalRepository()
let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  shop = await seedShop()
})

async function addLegacyDuplicate() {
  const original = (await repository.getAll('BookSupply') as Rec<'BookSupply'>[]).find((supply) => supply.id === shop.supplyId)!
  // Older data: a second line for the same book and supplier, starting later at a higher price.
  await repository.put({ ...original, id: 'legacy-line', mrpPaise: 25000, salePricePaise: 22500, priceHistory: undefined, effectiveDate: '2026-06-01' }, 'legacy-line')
  await new InventoryService(repository).receive(shop.fairAId, '2026-12-19', [{ bookSupplyId: 'legacy-line', quantity: 4 }])
}

describe('merging duplicate price lines automatically', () => {
  it('keeps the oldest line, moves stock and prices onto it, and leaves other books alone', async () => {
    await addLegacyDuplicate()
    const replaced = await new BookService(repository).mergeAllDuplicateSupplies()
    expect(replaced).toEqual({ 'legacy-line': shop.supplyId })
    const supplies = await repository.getAll('BookSupply') as Rec<'BookSupply'>[]
    expect(supplies.map((supply) => supply.id).sort()).toEqual([shop.oldSupplyId, shop.publisherSupplyId, shop.supplyId].sort())
    const kept = supplies.find((supply) => supply.id === shop.supplyId)!
    expect(kept.priceHistory?.map((price) => [price.effectiveDate, price.mrpPaise])).toEqual([['2026-01-01', 22000], ['2026-06-01', 25000]])
    const movements = await repository.getAll('InventoryMovement') as Rec<'InventoryMovement'>[]
    // 5 received, 1 sold in Fair A, plus the 4 copies from the duplicate line.
    expect(stockFromMovements(movements.filter((movement) => movement.fairId === shop.fairAId))[shop.supplyId]).toBe(8)
  })

  it('points combo packs at the kept line', async () => {
    await addLegacyDuplicate()
    const pack = await new ComboPackService(repository).create({ name: 'Duo', pricePaise: 40000, active: true, items: [
      { bookSupplyId: 'legacy-line', packShareBps: 5000, storeShareBps: 4000 },
      { bookSupplyId: shop.publisherSupplyId, packShareBps: 5000, storeShareBps: 2000 },
    ] })
    await new BookService(repository).mergeAllDuplicateSupplies()
    const stored = (await repository.getAll('ComboPack') as Rec<'ComboPack'>[]).find((item) => item.id === pack.id)!
    expect(stored.items.map((item) => item.bookSupplyId)).toEqual([shop.supplyId, shop.publisherSupplyId])
  })

  it('does nothing when there are no duplicates', async () => {
    expect(await new BookService(repository).mergeAllDuplicateSupplies()).toEqual({})
  })

  it('leaves lines alone when they have different prices on the same date, so no price is lost', async () => {
    const original = (await repository.getAll('BookSupply') as Rec<'BookSupply'>[]).find((supply) => supply.id === shop.supplyId)!
    await repository.put({ ...original, id: 'same-date', mrpPaise: 25000, salePricePaise: 22500, priceHistory: undefined, effectiveDate: '2026-01-01' }, 'same-date')
    expect(await new BookService(repository).mergeAllDuplicateSupplies()).toEqual({})
    expect((await repository.getAll('BookSupply') as Rec<'BookSupply'>[]).some((supply) => supply.id === 'same-date')).toBe(true)
  })

  it('merges lines whose prices on the same date are equal', async () => {
    const original = (await repository.getAll('BookSupply') as Rec<'BookSupply'>[]).find((supply) => supply.id === shop.supplyId)!
    await repository.put({ ...original, id: 'same-price', priceHistory: undefined }, 'same-price')
    expect(await new BookService(repository).mergeAllDuplicateSupplies()).toEqual({ 'same-price': shop.supplyId })
  })
})

describe('OnlyCartoons profit split', () => {
  async function addMembers() {
    const partners = new PartnerService(repository)
    const creator = (await partners.list()).find((partner) => partner.id === shop.creatorId)!
    await partners.update({ ...creator, member: true }, 'Joins OnlyCartoons')
    for (const name of ['Member Two', 'Member Three', 'Member Four']) {
      await partners.create({ name, partnerType: 'creator', contact: '', notes: '', defaultStoreShareBps: 5000, active: true, member: true })
    }
  }

  it('gives each member their own sales and an equal part of the operating result', async () => {
    await addMembers()
    await new ExpenseService(repository).create({ fairId: shop.fairAId, businessDate: '2026-12-19', category: 'Stall', amountPaise: 1001, paymentMode: 'cash', paidBy: '', chargeType: 'overhead', partnerId: null, reason: '', notes: '' })
    const split = await new FinancialService(repository).profitSplit(shop.fairAId)
    const summary = await new FinancialService(repository).salesSummary(shop.fairAId)
    expect(split.sharedProfitPaise).toBe(summary.operatingResultPaise)
    expect(split.members.map((member) => member.name)).toEqual(['Creator One', 'Member Four', 'Member Three', 'Member Two'])
    // Bill A·11 sold Test Book by Creator One in Fair A.
    expect(split.members[0].ownSalesPaise).toBe(summary.partnerEarningsPaise)
    expect(split.members.slice(1).every((member) => member.ownSalesPaise === 0)).toBe(true)
    // Equal parts that add up exactly; a leftover paisa goes to the first members by name.
    const parts = split.members.map((member) => member.profitSharePaise)
    expect(parts.reduce((sum, part) => sum + part, 0)).toBe(split.sharedProfitPaise)
    expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1)
    expect(split.members.every((member) => member.totalPaise === member.ownSalesPaise + member.profitSharePaise)).toBe(true)
  })

  it('splits a loss equally too', async () => {
    await addMembers()
    await new ExpenseService(repository).create({ fairId: shop.fairAId, businessDate: '2026-12-19', category: 'Stall', amountPaise: 1_000_003, paymentMode: 'cash', paidBy: '', chargeType: 'overhead', partnerId: null, reason: '', notes: '' })
    const split = await new FinancialService(repository).profitSplit(shop.fairAId)
    expect(split.sharedProfitPaise).toBeLessThan(0)
    const parts = split.members.map((member) => member.profitSharePaise)
    expect(parts.reduce((sum, part) => sum + part, 0)).toBe(split.sharedProfitPaise)
    expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1)
  })

  it('has no members until partners are marked', async () => {
    expect((await new FinancialService(repository).profitSplit()).members).toEqual([])
  })

  it('counts a returned book against the member’s own sales', async () => {
    await addMembers()
    const sales = new SalesService(repository)
    const before = (await new FinancialService(repository).profitSplit(shop.fairAId)).members[0].ownSalesPaise
    const bill = (await repository.getAll('SalesBill') as Rec<'SalesBill'>[]).find((item) => item.fairId === shop.fairAId)!
    const line = (await repository.getAll('SalesLine') as Rec<'SalesLine'>[]).find((item) => item.billId === bill.id)!
    await sales.returnBooks({ billId: bill.id, businessDate: '2026-12-19', items: [{ salesLineId: line.id, quantity: 1 }], refundMode: 'cash', reason: 'Damaged' })
    const after = (await new FinancialService(repository).profitSplit(shop.fairAId)).members[0].ownSalesPaise
    expect(after).toBeLessThan(before)
  })
})
