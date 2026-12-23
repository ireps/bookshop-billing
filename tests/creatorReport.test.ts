import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { BookService } from '../src/services/masterData'
import { InventoryService, SalesService } from '../src/services/transactions'
import { SettlementService } from '../src/services/finance'
import { FinanceReportService } from '../src/services/financeReports'
import { CreatorReportService } from '../src/services/creatorReport'
import { repository, seedShop, type SeededShop } from './uiSeed'

let shop: SeededShop
let viaPublisherId: string
const sales = new SalesService(repository)
const test = (bookSupplyId: string, quantity = 1, saleUnitPaise = 19800) => ({ bookSupplyId, quantity, mrpUnitPaise: 22000, saleUnitPaise })
const sale = (billNumber: string, businessDate: string, lines: ReturnType<typeof test>[]) =>
  sales.saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber, businessDate, paymentMode: 'cash', lines })

beforeEach(async () => {
  await db.delete()
  await db.open()
  shop = await seedShop()
  // Creator One's Test Book is also sold through Publisher Co: copies are Creator One's, the money goes to Publisher Co.
  viaPublisherId = (await new BookService(repository).createSupply({ bookId: shop.bookId, settlementPartnerId: shop.publisherId, mrpPaise: 22000, effectiveDate: '2026-01-01', active: true })).id
  await new InventoryService(repository).receive(shop.fairAId, '2026-12-20', [{ bookSupplyId: viaPublisherId, quantity: 3 }])
  // A·11 (seed, 12-19): 1 Test Book.
  await sale('12', '2026-12-20', [test(shop.supplyId, 2)])
  await sale('13', '2026-12-20', [test(viaPublisherId), { bookSupplyId: shop.publisherSupplyId, quantity: 1, mrpUnitPaise: 30000, saleUnitPaise: 27000 }])
  const bill14 = await sale('14', '2026-12-21', [test(shop.supplyId)])
  const line14 = (await repository.getAll('SalesLine') as { id: string; billId: string }[]).find((line) => line.billId === bill14.id)!
  await sales.returnBooks({ billId: bill14.id, businessDate: '2026-12-21', reason: 'Wrong book', refundMode: 'cash', items: [{ salesLineId: line14.id, quantity: 1 }] })
  const bill15 = await sale('15', '2026-12-21', [test(shop.supplyId)])
  await sales.voidSale(bill15.id, 'Mistake')
  await new SettlementService(repository).settle({ fairId: shop.fairAId, partnerId: shop.creatorId, direction: 'paid-to-partner', amountPaise: 5000, paymentMode: 'cash', reference: '', businessDate: '2026-12-21' })
})

describe('Creator report: one fair', () => {
  it('lists the creator’s books with received, sold, left, sales and earnings', async () => {
    const report = await new CreatorReportService(repository).build(shop.creatorId, shop.fairAId)
    const testBook = report.books.find((book) => book.title === 'Test Book')!
    // 5 received + 3 through Publisher Co; sold 1 + 2 + 1 + 1 − 1 returned (the void doesn't count).
    expect(testBook).toMatchObject({ received: 8, sold: 4, left: 4, netSalePaise: 19800 * 4, earningsPaise: 8800 * 3 })
    expect(testBook.paidToOthers).toEqual(['Publisher Co'])
    expect(report.books.find((book) => book.title === 'Old Book')).toMatchObject({ received: 5, sold: 0, left: 5 })
    expect(report.books.some((book) => book.title === 'Publisher Book')).toBe(false)
    expect(report.summary).toMatchObject({ books: 2, received: 13, sold: 4, left: 9, netSalePaise: 79200, earningsPaise: 26400, paidPaise: 5000, balancePaise: 21400 })
  })

  it('gives sales day by day with running totals', async () => {
    const { days } = await new CreatorReportService(repository).build(shop.creatorId, shop.fairAId)
    expect(days.map(({ date, bills, copies, netSalePaise, earningsPaise, salesToDatePaise }) => ({ date, bills, copies, netSalePaise, earningsPaise, salesToDatePaise }))).toEqual([
      { date: '2026-12-19', bills: 1, copies: 1, netSalePaise: 19800, earningsPaise: 8800, salesToDatePaise: 19800 },
      { date: '2026-12-20', bills: 2, copies: 3, netSalePaise: 59400, earningsPaise: 17600, salesToDatePaise: 79200 },
      { date: '2026-12-21', bills: 1, copies: 0, netSalePaise: 0, earningsPaise: 0, salesToDatePaise: 79200 },
    ])
  })

  it('lists the bills with only the creator’s books on them, newest first, voids included', async () => {
    const { bills } = await new CreatorReportService(repository).build(shop.creatorId, shop.fairAId)
    expect(bills.map((bill) => [bill.label, bill.status, bill.copies, bill.amountPaise, bill.returnedCopies])).toEqual([
      ['A · 15', 'void', 1, 19800, 0],
      ['A · 14', 'posted', 1, 19800, 1],
      ['A · 13', 'posted', 1, 19800, 0],
      ['A · 12', 'posted', 2, 39600, 0],
      ['A · 11', 'posted', 1, 19800, 0],
    ])
    expect(bills.find((bill) => bill.label === 'A · 13')!.titles).toEqual(['Test Book'])
  })

  it('matches Finance → Partner shares for the same fair', async () => {
    const report = await new CreatorReportService(repository).build(shop.creatorId, shop.fairAId)
    const finance = (await new FinanceReportService(repository).build(shop.fairAId)).partners.find((row) => row.partnerId === shop.creatorId)!
    expect(report.money).toMatchObject({ earningsPaise: finance.earningsPaise, paidPaise: finance.paidPaise, chargesPaise: finance.chargesPaise, balancePaise: finance.balancePaise })
    expect(report.money.statement.length).toBeGreaterThan(0)
  })

  it('a publisher sees the books they supply for others, counting only their own price lines', async () => {
    const report = await new CreatorReportService(repository).build(shop.publisherId, shop.fairAId)
    const own = report.books.find((book) => book.title === 'Publisher Book')!
    const supplied = report.books.find((book) => book.title === 'Test Book')!
    expect(own).toMatchObject({ role: 'creator', received: 5, sold: 1, earningsPaise: 18000 })
    expect(supplied).toMatchObject({ role: 'supplier', creatorName: 'Creator One', received: 3, sold: 1, left: 2, earningsPaise: 19800 - 6600 })
  })
})

describe('Creator report: all fairs and one book', () => {
  it('adds up every fair', async () => {
    const report = await new CreatorReportService(repository).build(shop.creatorId)
    expect(report.books.find((book) => book.title === 'Test Book')).toMatchObject({ received: 13, sold: 5, left: 8 })
    expect(report.summary.netSalePaise).toBe(79200 + 19800)
  })

  it('a book’s report gives its stock per fair, prices, days and bills', async () => {
    const book = await new CreatorReportService(repository).book(shop.bookId)
    expect(book.title).toBe('Test Book')
    expect(book.creatorName).toBe('Creator One')
    expect(book.fairs.map((fair) => [fair.fairName, fair.received, fair.sold, fair.left])).toEqual([['Fair A', 8, 4, 4], ['Fair B', 5, 1, 4]])
    expect(book.priceLines.map((line) => line.supplierName).sort()).toEqual(['Creator One', 'Publisher Co'])
    expect(book.bills.map((bill) => bill.label)).toEqual(['A · 15', 'A · 14', 'A · 13', 'A · 12', 'A · 22', 'A · 11'].filter((label) => book.bills.some((bill) => bill.label === label)))
    expect(book.bills).toHaveLength(6)
    expect(book.days.at(-1)!.salesToDatePaise).toBe(99000)
  })
})

describe('Creator report after a book’s creator or supplier is changed', () => {
  const put = async <T extends { type: string; id: string }>(type: T['type'], id: string, change: Partial<T>) => {
    const record = (await repository.getAll(type as never) as T[]).find((item) => item.id === id)!
    await repository.put({ ...record, ...change } as never)
  }

  it('a book moved to another creator: its sales go with it; the old creator keeps what was paid to them', async () => {
    const other = (await new (await import('../src/services/masterData')).PartnerService(repository).create({ name: 'Creator Two', partnerType: 'creator', defaultStoreShareBps: 5000, active: true } as never)).id
    await put('Book', shop.bookId, { creatorPartnerId: other })
    const service = new CreatorReportService(repository)
    const two = await service.build(other, shop.fairAId)
    expect(two.books.map((row) => [row.title, row.role, row.sold, row.netSalePaise])).toEqual([['Test Book', 'creator', 4, 79200]])
    // Creator One is still paid for their own price line of Test Book, so it shows there with those sales and earnings.
    const one = await service.build(shop.creatorId, shop.fairAId)
    const row = one.books.find((item) => item.title === 'Test Book')!
    expect([row.role, row.netSalePaise, row.earningsPaise]).toEqual(['supplier', 59400, 26400])
    expect(one.summary.netSalePaise).toBe(sum(one.books.map((item) => item.netSalePaise)))
    expect(one.summary.netSalePaise).toBe(sum(one.days.map((day) => day.netSalePaise)))
  })

  it('a price line moved to another supplier: the old supplier still sees the sales they were paid for', async () => {
    await put('BookSupply', viaPublisherId, { settlementPartnerId: shop.creatorId })
    const publisher = await new CreatorReportService(repository).build(shop.publisherId, shop.fairAId)
    const row = publisher.books.find((item) => item.title === 'Test Book')!
    expect([row.netSalePaise, row.earningsPaise]).toEqual([19800, 13200])
    expect(publisher.summary.netSalePaise).toBe(sum(publisher.days.map((day) => day.netSalePaise)))
    expect(publisher.bills.map((bill) => bill.label)).toEqual(['A · 13'])
  })
})

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)
