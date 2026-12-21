import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { FinanceReportService, collectionsCsv, partnerSharesCsv, packsCsv, booksCsv } from '../src/services/financeReports'
import { SalesService } from '../src/services/transactions'
import { ExpenseService, ReconciliationService, SettlementService } from '../src/services/finance'
import { ComboPackService } from '../src/services/comboPacks'
import type { EntityEnvelope } from '../src/types/domain'
import { repository, seedShop, type SeededShop } from './uiSeed'

let shop: SeededShop
const sales = () => new SalesService(repository)
const report = (fairId?: string) => new FinanceReportService(repository).build(fairId)

/**
 * Fair A, on top of the seed's A·11 (Test Book, ₹198 cash, 2026-12-19):
 * 2026-12-20: A·12 two Publisher Books online (₹540), one returned online (₹270); A·13 Test Book cash, ₹18 short;
 * a ₹50 business expense and a ₹10 charge to Creator One, both cash; ₹50 cash paid to Creator One; a cash check.
 */
async function busyDay() {
  const publisherLine = { bookSupplyId: shop.publisherSupplyId, quantity: 2, mrpUnitPaise: 30000, saleUnitPaise: 27000 }
  const testLine = { bookSupplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800 }
  await sales().saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', lines: [publisherLine], paymentMode: 'online' })
  await sales().saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '13', businessDate: '2026-12-20', lines: [testLine], paymentMode: 'cash', shortPaidPaise: 1800 })
  const bills = await repository.getAll('SalesBill') as Extract<EntityEnvelope, { type: 'SalesBill' }>[]
  const a12 = bills.find((bill) => bill.billNumber === '12')!
  const line = (await repository.getAll('SalesLine') as Extract<EntityEnvelope, { type: 'SalesLine' }>[]).find((item) => item.billId === a12.id)!
  await sales().returnBooks({ billId: a12.id, businessDate: '2026-12-20', items: [{ salesLineId: line.id, quantity: 1 }], refundMode: 'online', reason: 'Changed mind' })
  const expenses = new ExpenseService(repository)
  await expenses.create({ fairId: shop.fairAId, category: 'Tea', businessDate: '2026-12-20', amountPaise: 5000, paymentMode: 'cash', paidBy: 'Shop', partnerId: null, chargeType: 'overhead', reason: 'Tea', notes: '' })
  await expenses.create({ fairId: shop.fairAId, category: 'Bag', businessDate: '2026-12-20', amountPaise: 1000, paymentMode: 'cash', paidBy: 'Shop', partnerId: shop.creatorId, chargeType: 'partner', reason: 'Bag', notes: '' })
  await new SettlementService(repository).settle({ fairId: shop.fairAId, partnerId: shop.creatorId, direction: 'paid-to-partner', amountPaise: 5000, paymentMode: 'cash', reference: '', businessDate: '2026-12-20' })
  await new ReconciliationService(repository).closeDay({ fairId: shop.fairAId, businessDate: '2026-12-20', openingFloatPaise: 1000, reason: '', countedOnlinePaise: 54000 }, 7500)
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  shop = await seedShop()
})

describe('Finance report: sales overview', () => {
  it('goes from MRP to net sales and to OnlyCartoons’ result, and the steps add up', async () => {
    await busyDay()
    const { sales: s } = await report(shop.fairAId)
    expect(s.billCount).toBe(3)
    expect(s.copies).toBe(3)
    expect(s.grossMrpPaise).toBe(104000)
    expect(s.discountPaise).toBe(10400)
    expect(s.billedPaise).toBe(93600)
    expect(s.refundsPaise).toBe(27000)
    expect(s.netSalePaise).toBe(66600)
    expect(s.shortPaidPaise).toBe(1800)
    expect(s.collectedPaise).toBe(64800)
    expect(s.partnerEarningsPaise).toBe(35600)
    expect(s.storeSharePaise).toBe(31000)
    expect(s.expensesPaise).toBe(5000)
    expect(s.resultPaise).toBe(24200)
    expect(s.grossMrpPaise - s.discountPaise - s.refundsPaise).toBe(s.netSalePaise)
  })

  it('covers every fair when no fair is chosen, and leaves out void bills', async () => {
    const bill = (await repository.getAll('SalesBill') as Extract<EntityEnvelope, { type: 'SalesBill' }>[]).find((item) => item.billNumber === '22')!
    await sales().voidSale(bill.id, 'Mistake')
    const { sales: s } = await report()
    expect(s.billCount).toBe(1)
    expect(s.voidCount).toBe(1)
    expect(s.netSalePaise).toBe(19800)
  })
})

describe('Finance report: collections', () => {
  it('shows each day’s money in and out, and the cash check next to it', async () => {
    await busyDay()
    const { days, collections } = await report(shop.fairAId)
    expect(days.map((day) => day.date)).toEqual(['2026-12-19', '2026-12-20'])
    const day = days[1]
    expect(day.billCount).toBe(2)
    expect(day.copies).toBe(3)
    expect(day.returnedCopies).toBe(1)
    expect(day.cashPaise).toBe(18000)
    expect(day.onlinePaise).toBe(54000)
    expect(day.refundsPaise).toBe(27000)
    expect(day.shortPaise).toBe(1800)
    expect(day.expensesPaise).toBe(6000)
    expect(day.partnersOutPaise).toBe(5000)
    expect(day.partnersInPaise).toBe(0)
    expect(day.cashCheck).toEqual({ expectedCashPaise: 8000, countedCashPaise: 7500, cashDifferencePaise: -500, expectedOnlinePaise: 54000, countedOnlinePaise: 54000, onlineDifferencePaise: 0 })
    expect(days[0].cashCheck).toBeNull()
    expect(collections.cashPaise).toBe(19800 + 18000)
    expect(collections.onlinePaise).toBe(54000)
    expect(collections.refundsCashPaise).toBe(0)
    expect(collections.refundsOnlinePaise).toBe(27000)
    expect(collections.expensesCashPaise).toBe(6000)
    expect(collections.partnersOutCashPaise).toBe(5000)
    expect(collections.netCashPaise).toBe(19800 + 18000 - 6000 - 5000)
    expect(collections.netOnlinePaise).toBe(54000 - 27000)
    expect(collections.cashDifferencePaise).toBe(-500)
  })
})

describe('Finance report: shares by partner', () => {
  it('shows each partner’s sales, the two shares, charges, payments and what is owed', async () => {
    await busyDay()
    const { partners } = await report(shop.fairAId)
    const creator = partners.find((row) => row.partnerId === shop.creatorId)!
    expect(creator).toMatchObject({ name: 'Creator One', copies: 2, netSalePaise: 39600, storeSharePaise: 22000, earningsPaise: 17600, chargesPaise: 1000, paidPaise: 5000, receivedPaise: 0, balancePaise: 11600 })
    const publisher = partners.find((row) => row.name === 'Publisher Co')!
    expect(publisher).toMatchObject({ copies: 1, netSalePaise: 27000, storeSharePaise: 9000, earningsPaise: 18000, balancePaise: 18000 })
    const totals = partners.reduce((sum, row) => sum + row.storeSharePaise, 0)
    expect(totals).toBe(31000)
  })
})

describe('Finance report: books and combo packs', () => {
  it('lists books with OnlyCartoons’ share, and combo packs with packs sold', async () => {
    const pack = await new ComboPackService(repository).create({ name: 'Duo', pricePaise: 40000, active: true, items: [
      { bookSupplyId: shop.supplyId, packShareBps: 0, storeShareBps: 4000, pricePaise: 15000 },
      { bookSupplyId: shop.publisherSupplyId, packShareBps: 0, storeShareBps: 2000, pricePaise: 25000 },
    ] })
    await sales().saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', lines: [], packs: [{ comboPackId: pack.id, quantity: 2 }], paymentMode: 'cash' })
    const { packs, books } = await report(shop.fairAId)
    expect(packs).toEqual([{ comboPackId: pack.id, name: 'Duo', bills: 1, packsSold: 2, netSalePaise: 80000, storeSharePaise: expect.any(Number), partnerEarningsPaise: expect.any(Number) }])
    expect(packs[0].storeSharePaise + packs[0].partnerEarningsPaise).toBe(80000)
    const test = books.find((row) => row.title === 'Test Book')!
    expect(test.quantity).toBe(3)
    expect(test.inPacks).toBe(2)
    expect(test.storeSharePaise).toBe(test.netSalePaise - test.partnerEarningsPaise)
  })
})

describe('Finance report CSVs', () => {
  it('writes each table as CSV with rupees', async () => {
    await busyDay()
    const data = await report(shop.fairAId)
    expect(collectionsCsv(data.days).split('\n')[0]).toContain('Date')
    expect(collectionsCsv(data.days)).toContain('2026-12-20')
    expect(partnerSharesCsv(data.partners)).toContain('Creator One')
    expect(partnerSharesCsv(data.partners)).toContain('116.00')
    expect(booksCsv(data.books)).toContain('Test Book')
    expect(packsCsv(data.packs).split('\n')).toHaveLength(1)
  })
})

describe('Finance report (review fixes)', () => {
  it('counts a refund in the collections of the fair and day it was paid out, like the cash check', async () => {
    const bill = (await repository.getAll('SalesBill') as Extract<EntityEnvelope, { type: 'SalesBill' }>[]).find((item) => item.billNumber === '11')!
    const line = (await repository.getAll('SalesLine') as Extract<EntityEnvelope, { type: 'SalesLine' }>[]).find((item) => item.billId === bill.id)!
    const refund = await sales().returnBooks({ billId: bill.id, businessDate: '2026-12-21', items: [{ salesLineId: line.id, quantity: 1 }], refundMode: 'cash', reason: 'Back' })
    // Pretend the money went back at Fair B's stall.
    await repository.put({ ...refund, fairId: shop.fairBId } as never, refund.id)
    const fairB = await report(shop.fairBId)
    expect(fairB.collections.refundsCashPaise).toBe(19800)
    expect(fairB.days.find((day) => day.date === '2026-12-21')?.refundsPaise).toBe(19800)
    const fairA = await report(shop.fairAId)
    expect(fairA.collections.refundsCashPaise).toBe(0)
    // Sales figures stay with the bill's fair.
    expect(fairA.sales.refundsPaise).toBe(19800)
  })

  it('adds up online check figures only from cash checks where online was counted', async () => {
    await new ReconciliationService(repository).closeDay({ fairId: shop.fairAId, businessDate: '2026-12-19', openingFloatPaise: 0, reason: '', countedOnlinePaise: 0 }, 19800)
    await new ReconciliationService(repository).closeDay({ fairId: shop.fairBId, businessDate: '2026-12-19', openingFloatPaise: 0, reason: '' }, 19800)
    const closings = await repository.getAll('DailyClosing') as Extract<EntityEnvelope, { type: 'DailyClosing' }>[]
    const b = closings.find((item) => item.fairId === shop.fairBId)!
    await repository.put({ ...b, expectedOnlinePaise: 5000 } as never, b.id)
    const check = (await report()).days[0].cashCheck!
    expect(check.expectedOnlinePaise).toBe(0)
    expect(check.countedOnlinePaise).toBe(0)
  })
})

describe('Finance report: running totals', () => {
  it('adds up net sales, cash and online day by day', async () => {
    await busyDay()
    const { days } = await report(shop.fairAId)
    expect(days.map((day) => day.salesToDatePaise)).toEqual([19800, 19800 + 54000 + 19800 - 27000])
    expect(days.map((day) => day.cashToDatePaise)).toEqual([19800, 19800 + 18000])
    expect(days.map((day) => day.onlineToDatePaise)).toEqual([0, 54000])
  })

  it('puts the running totals in the CSV', async () => {
    await busyDay()
    const csv = collectionsCsv((await report(shop.fairAId)).days).split('\n')
    expect(csv[0]).toContain('Net sales so far,Cash so far,Online so far')
    expect(csv[2]).toContain('666.00,378.00,540.00')
  })
})
