import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { FairCloseService, FinancialService, ReconciliationService, SettlementService } from '../src/services/finance'
import { BookService } from '../src/services/masterData'
import { InventoryService, SalesService, type SaleLineInput } from '../src/services/transactions'
import { ReportService, billsCsv, partnerStatementCsv } from '../src/services/reports'
import { DEFAULT_SETTINGS, SettingsService, backupDue } from '../src/services/settings'
import { BackupService } from '../src/services/backup'
import { rupees, toCsv } from '../src/domain/csv'
import { lowStockItems, groupByPartner } from '../src/domain/stockAlerts'
import { filterBills } from '../src/domain/billSearch'
import { hashToRoute, routeToHash } from '../src/domain/routes'
import { ENTITY_TYPES, type EntityEnvelope } from '../src/types/domain'
import { repository, seedShop, type SeededShop } from './uiSeed'

type Bill = Extract<EntityEnvelope, { type: 'SalesBill' }>
type Line = Extract<EntityEnvelope, { type: 'SalesLine' }>

let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  shop = await seedShop()
})

const testBookLine = (quantity: number): SaleLineInput => ({
  bookSupplyId: shop.supplyId, quantity, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000,
  bookId: shop.bookId, creatorPartnerId: shop.creatorId, settlementPartnerId: shop.creatorId,
})

async function sellThree(billNumber = '30', paymentMode: 'cash' | 'online' = 'cash') {
  return new SalesService(repository).saveSale({
    fairId: shop.fairAId, billBookCode: 'A', billNumber, businessDate: '2026-12-20', lines: [testBookLine(3)], paymentMode,
  })
}

async function linesOf(billId: string) {
  return (await repository.getAll('SalesLine') as Line[]).filter((line) => line.billId === billId)
}

const stockOfTestBook = async () => (await new InventoryService(repository).availableStock(shop.fairAId))[shop.supplyId] ?? 0

describe('CSV helpers', () => {
  it('writes money in rupees, not paise', () => {
    expect(rupees(123456)).toBe('1234.56')
    expect(rupees(5)).toBe('0.05')
    expect(rupees(-1500)).toBe('-15.00')
  })

  it('quotes commas, quotes and new lines, and defuses spreadsheet formulas', () => {
    expect(toCsv([['a,b', 'say "hi"', 'two\nlines', 3]])).toBe('"a,b","say ""hi""","two\nlines",3')
    expect(toCsv([['=SUM(A1)', '-15.00']])).toBe("'=SUM(A1),-15.00")
  })
})

describe('Bill search', () => {
  const bill = (id: string, fairId: string, billNumber: string, businessDate: string, enteredAt: string) =>
    ({ type: 'SalesBill', id, fairId, billBookCode: 'A', billNumber, businessDate, enteredAt } as Bill)
  const bills = [
    bill('1', 'f1', '11', '2026-12-19', '2026-12-19T10:00:00Z'),
    bill('2', 'f1', '110', '2026-12-20', '2026-12-20T10:00:00Z'),
    bill('3', 'f2', '211', '2026-12-20', '2026-12-20T11:00:00Z'),
  ]

  it('filters by fair, date and bill number, newest first', () => {
    expect(filterBills(bills, {}).map((item) => item.id)).toEqual(['3', '2', '1'])
    expect(filterBills(bills, { fairId: 'f1' }).map((item) => item.id)).toEqual(['2', '1'])
    expect(filterBills(bills, { date: '2026-12-20' }).map((item) => item.id)).toEqual(['3', '2'])
    expect(filterBills(bills, { number: ' 11 ' }).map((item) => item.id)).toEqual(['2', '1'])
  })
})

describe('Low-stock alerts', () => {
  it('flags active supplies at or below their threshold, falling back to the default', () => {
    const supplies = [
      { id: 's1', active: true, settlementPartnerId: 'p1' },
      { id: 's2', active: true, settlementPartnerId: 'p1', lowStockThreshold: 5 },
      { id: 's3', active: false, settlementPartnerId: 'p2' },
      { id: 's4', active: true, settlementPartnerId: 'p2' },
    ] as Extract<EntityEnvelope, { type: 'BookSupply' }>[]
    // s4 has no movements at this fair, so it is not stocked here and not an alert.
    const items = lowStockItems({ s1: 2, s2: 4, s3: 0 }, supplies, 2)
    expect(items.map((item) => [item.supply.id, item.quantity, item.threshold])).toEqual([['s1', 2, 2], ['s2', 4, 5]])
    expect(lowStockItems({ s1: 3 }, supplies, 2)).toEqual([])
    expect(Object.keys(groupByPartner(items))).toEqual(['p1'])
  })
})

describe('Routes for the new screens', () => {
  it('has hash routes for Bills and Settings', () => {
    expect(hashToRoute('#/bills').destination).toBe('bills')
    expect(hashToRoute('#/settings').destination).toBe('settings')
    expect(routeToHash({ destination: 'settings', inventoryTab: 'receive' })).toBe('#/settings')
  })
})

describe('Settings', () => {
  it('starts from defaults and saves validated changes', async () => {
    const settings = new SettingsService(repository)
    expect(await settings.get()).toEqual(DEFAULT_SETTINGS)
    await settings.save({ shopName: 'Comic Corner', defaultDiscountBps: 1500, defaultStoreShareBps: 4000, backupReminderDays: 2, lowStockThreshold: 3 })
    expect(await settings.get()).toMatchObject({ shopName: 'Comic Corner', defaultDiscountBps: 1500, defaultStoreShareBps: 4000, backupReminderDays: 2, lowStockThreshold: 3 })
    await expect(settings.save({ shopName: ' ' })).rejects.toThrow('Enter a shop name')
    await expect(settings.save({ defaultStoreShareBps: 12000 })).rejects.toThrow('between 0% and 100%')
    await expect(settings.save({ backupReminderDays: 0 })).rejects.toThrow('Backup reminder')
  })

  it('keeps settings in the backup', async () => {
    await new SettingsService(repository).save({ shopName: 'Comic Corner' })
    const text = await (await new BackupService().createLocalPackage()).text()
    expect(text).toContain('Comic Corner')
  })

  it('reminds about backups after the chosen number of days', () => {
    const now = new Date('2026-12-20T12:00:00')
    expect(backupDue(null, now, 1)).toBe(true)
    expect(backupDue(new Date('2026-12-20T08:00:00').toISOString(), now, 1)).toBe(false)
    expect(backupDue(new Date('2026-12-19T08:00:00').toISOString(), now, 1)).toBe(true)
    expect(backupDue(new Date('2026-12-19T08:00:00').toISOString(), now, 2)).toBe(false)
  })
})

describe('Finance PIN', () => {
  it('sets, checks, changes and removes a 4–6 digit PIN without storing it in plain text', async () => {
    const settings = new SettingsService(repository)
    expect(await settings.hasPin()).toBe(false)
    await expect(settings.setPin('12a4')).rejects.toThrow('4 to 6 digits')
    await settings.setPin('1234')
    expect(await settings.hasPin()).toBe(true)
    // No stored value is the PIN itself (a random salt or hash may happen to contain the digits 1234).
    const stored = JSON.stringify(await repository.getAll('Settings'))
    expect(stored).not.toMatch(/"1234"/)
    expect(Object.values((await repository.getAll('Settings'))[0] as Record<string, unknown>)).not.toContain('1234')
    expect(await settings.verifyPin('1234')).toBe(true)
    expect(await settings.verifyPin('4321')).toBe(false)
    await expect(settings.setPin('5678')).rejects.toThrow('current PIN')
    await expect(settings.setPin('5678', '0000')).rejects.toThrow('current PIN')
    await settings.setPin('567890', '1234')
    expect(await settings.verifyPin('567890')).toBe(true)
    await expect(settings.removePin('1234')).rejects.toThrow('current PIN')
    await settings.removePin('567890')
    expect(await settings.hasPin()).toBe(false)
  })

  it('can be reset without the old PIN, leaving a visible trace', async () => {
    const settings = new SettingsService(repository)
    await settings.setPin('1234')
    await expect(settings.resetPin('reset')).rejects.toThrow('RESET PIN')
    await settings.resetPin('RESET PIN')
    expect(await settings.hasPin()).toBe(false)
    expect((await settings.get()).pinResetAt).toBeTruthy()
    const audits = await repository.getAll('AuditLog') as Extract<EntityEnvelope, { type: 'AuditLog' }>[]
    expect(audits.some((audit) => audit.operation === 'finance-pin-reset')).toBe(true)
  })
})

describe('Single-book returns', () => {
  it('returns some copies: stock comes back, the refund and partner earnings are reversed pro rata', async () => {
    const bill = await sellThree()
    const [line] = await linesOf(bill.id)
    const before = await stockOfTestBook()
    const balanceBefore = (await new FinancialService(repository).partnerBalances())[shop.creatorId]
    const saved = await new SalesService(repository).returnBooks({
      billId: bill.id, businessDate: '2026-12-20', items: [{ salesLineId: line.id, quantity: 1 }], refundMode: 'cash', reason: 'Torn cover',
    })
    expect(saved.refundPaise).toBe(Math.round(line.netSellingAmountPaise / 3))
    expect(await stockOfTestBook()).toBe(before + 1)
    const balanceAfter = (await new FinancialService(repository).partnerBalances())[shop.creatorId]
    expect(balanceBefore - balanceAfter).toBe(Math.round(line.partnerEarningsPaise / 3))
  })

  it('refunds exactly the line total once every copy is back, even when it does not divide evenly', async () => {
    const bill = await new SalesService(repository).saveSale({
      fairId: shop.fairAId, billBookCode: 'A', billNumber: '31', businessDate: '2026-12-20',
      lines: [testBookLine(3)], comboPricePaise: 50000, paymentMode: 'cash',
    })
    const [line] = await linesOf(bill.id)
    const sales = new SalesService(repository)
    const input = { billId: bill.id, businessDate: '2026-12-20', refundMode: 'cash' as const, reason: 'Changed mind' }
    const first = await sales.returnBooks({ ...input, items: [{ salesLineId: line.id, quantity: 1 }] })
    const second = await sales.returnBooks({ ...input, items: [{ salesLineId: line.id, quantity: 2 }] })
    expect(first.refundPaise + second.refundPaise).toBe(line.netSellingAmountPaise)
    const ledger = (await repository.getAll('PartnerLedgerEntry') as Extract<EntityEnvelope, { type: 'PartnerLedgerEntry' }>[])
      .filter((entry) => entry.partnerId === shop.creatorId && (entry.sourceId === bill.id || entry.sourceType === 'SalesReturn'))
    expect(ledger.reduce((sum, entry) => sum + entry.signedAmountPaise, 0)).toBe(0)
  })

  it('rejects returning more than is left on the line, and needs a reason', async () => {
    const bill = await sellThree()
    const [line] = await linesOf(bill.id)
    const sales = new SalesService(repository)
    const input = { billId: bill.id, businessDate: '2026-12-20', refundMode: 'cash' as const, reason: 'Duplicate copy' }
    await sales.returnBooks({ ...input, items: [{ salesLineId: line.id, quantity: 2 }] })
    await expect(sales.returnBooks({ ...input, items: [{ salesLineId: line.id, quantity: 2 }] })).rejects.toThrow('Only 1 of Test Book can still be returned')
    await expect(sales.returnBooks({ ...input, reason: ' ', items: [{ salesLineId: line.id, quantity: 1 }] })).rejects.toThrow('reason')
    await expect(sales.returnBooks({ ...input, items: [{ salesLineId: line.id, quantity: 0 }] })).rejects.toThrow('whole number')
  })

  it('blocks returns on void bills and closed fairs', async () => {
    const bill = await sellThree()
    const [line] = await linesOf(bill.id)
    const sales = new SalesService(repository)
    const input = { billId: bill.id, businessDate: '2026-12-20', refundMode: 'cash' as const, reason: 'Wrong book', items: [{ salesLineId: line.id, quantity: 1 }] }
    await sales.voidSale(bill.id, 'Duplicate entry')
    await expect(sales.returnBooks(input)).rejects.toThrow('Only posted bills')

    const other = await sellThree('32')
    const [otherLine] = await linesOf(other.id)
    const stock = await new InventoryService(repository).availableStock(shop.fairAId)
    await new FairCloseService(repository).closeFair(shop.fairAId, null, '2026-12-21', 'Fair over',
      Object.entries(stock).map(([bookSupplyId, quantity]) => ({ bookSupplyId, returned: quantity, carried: 0, damaged: 0, missing: 0 })))
    await expect(sales.returnBooks({ ...input, billId: other.id, items: [{ salesLineId: otherLine.id, quantity: 1 }] })).rejects.toThrow('Fair A is closed')
  })

  it('stops a bill with returns from being edited or voided, so stock and money are not reversed twice', async () => {
    const bill = await sellThree()
    const [line] = await linesOf(bill.id)
    const sales = new SalesService(repository)
    await sales.returnBooks({ billId: bill.id, businessDate: '2026-12-20', items: [{ salesLineId: line.id, quantity: 1 }], refundMode: 'cash', reason: 'Torn' })
    await expect(sales.voidSale(bill.id, 'Wrong book')).rejects.toThrow('returned books')
    await expect(sales.saveSale({
      fairId: shop.fairAId, billBookCode: 'A', billNumber: '30', businessDate: '2026-12-20', lines: [testBookLine(2)], paymentMode: 'cash',
      editingBillId: bill.id, correctionReason: 'Fix',
    })).rejects.toThrow('returned books')
  })

  it('takes cash refunds out of the daily cash check and refunds out of net sales', async () => {
    const bill = await sellThree()
    const [line] = await linesOf(bill.id)
    const before = await new FinancialService(repository).salesSummary(shop.fairAId)
    const returned = await new SalesService(repository).returnBooks({
      billId: bill.id, businessDate: '2026-12-20', items: [{ salesLineId: line.id, quantity: 1 }], refundMode: 'cash', reason: 'Torn',
    })
    const after = await new FinancialService(repository).salesSummary(shop.fairAId)
    expect(after.netSalePaise).toBe(before.netSalePaise - returned.refundPaise)
    expect(after.refundsPaise).toBe(returned.refundPaise)
    const closing = await new ReconciliationService(repository).closeDay({ fairId: shop.fairAId, businessDate: '2026-12-20', openingFloatPaise: 0, reason: '' }, 0)
    expect(closing.expectedClosingCashPaise).toBe(bill.netSalePaise - returned.refundPaise)
  })

  it('is a known record type, so backups that contain returns can be restored', () => {
    expect(ENTITY_TYPES).toContain('SalesReturn')
  })

  it('shows bill details with lines, payments, returns and history', async () => {
    const bill = await sellThree()
    const [line] = await linesOf(bill.id)
    const sales = new SalesService(repository)
    await sales.returnBooks({ billId: bill.id, businessDate: '2026-12-20', items: [{ salesLineId: line.id, quantity: 1 }], refundMode: 'online', reason: 'Torn' })
    const detail = await sales.billDetail(bill.id)
    expect(detail.fairName).toBe('Fair A')
    expect(detail.lines).toEqual([expect.objectContaining({ title: 'Test Book', supplierName: 'Creator One', returnedQuantity: 1 })])
    expect(detail.payments.map((payment) => payment.paymentMode)).toEqual(['cash'])
    expect(detail.returns).toHaveLength(1)
    expect(detail.audits.map((audit) => audit.operation)).toContain('posted')
  })
})

describe('Reports', () => {
  it('lists books sold, less returns', async () => {
    const bill = await sellThree()
    const [line] = await linesOf(bill.id)
    await new SalesService(repository).returnBooks({ billId: bill.id, businessDate: '2026-12-20', items: [{ salesLineId: line.id, quantity: 1 }], refundMode: 'cash', reason: 'Torn' })
    const rows = await new ReportService(repository).booksSold(shop.fairAId)
    // Bill A·11 sold 1, bill 30 sold 3 and 1 came back.
    expect(rows).toEqual([expect.objectContaining({ title: 'Test Book', creatorName: 'Creator One', supplierName: 'Creator One', quantity: 3 })])
  })

  it('gives sales by day with the cash and online split and refunds', async () => {
    await sellThree('30', 'online')
    const rows = await new ReportService(repository).salesByDay(shop.fairAId)
    expect(rows.map((row) => [row.date, row.billCount, row.cashPaise, row.onlinePaise])).toEqual([
      ['2026-12-19', 1, 19800, 0],
      ['2026-12-20', 1, 0, 3 * 19800],
    ])
  })

  it('reports stock remaining with low-stock flags', async () => {
    await new SettingsService(repository).save({ lowStockThreshold: 4 })
    const rows = await new ReportService(repository).stockReport(shop.fairAId)
    const testBook = rows.find((row) => row.bookSupplyId === shop.supplyId)
    expect(testBook).toMatchObject({ title: 'Test Book', supplierName: 'Creator One', quantity: 4, low: true })
    expect(rows.find((row) => row.bookSupplyId === shop.publisherSupplyId)).toMatchObject({ quantity: 5, low: false })
  })

  it('builds a partner statement whose running balance ends at the partner balance', async () => {
    const bill = await sellThree()
    const [line] = await linesOf(bill.id)
    await new SalesService(repository).returnBooks({ billId: bill.id, businessDate: '2026-12-20', items: [{ salesLineId: line.id, quantity: 1 }], refundMode: 'cash', reason: 'Torn' })
    await new SettlementService(repository).settle({ fairId: shop.fairAId, partnerId: shop.creatorId, direction: 'paid-to-partner', amountPaise: 5000, paymentMode: 'cash', reference: '', businessDate: '2026-12-21' })
    const statement = await new ReportService(repository).partnerStatement(shop.creatorId)
    const balances = await new FinancialService(repository).partnerBalances()
    expect(statement.balancePaise).toBe(balances[shop.creatorId])
    expect(statement.rows.at(-1)?.balancePaise).toBe(statement.balancePaise)
    expect(statement.rows.map((row) => row.description)).toEqual(expect.arrayContaining([
      'Sale: Test Book × 3 (bill A · 30)',
      'Return: Test Book × 1 (bill A · 30)',
      'Paid to partner (cash)',
    ]))
    expect(statement.rows.map((row) => row.date)).toEqual([...statement.rows.map((row) => row.date)].sort())
  })

  it('exports bills and statements as CSV in rupees with fair, bill book and payment mode', async () => {
    await new SalesService(repository).saveSale({
      fairId: shop.fairAId, billBookCode: 'A', billNumber: '40', businessDate: '2026-12-20', lines: [testBookLine(1)],
      paymentMode: 'split', cashPaise: 9800, onlinePaise: 10000,
    })
    const csv = await billsCsv(repository, shop.fairAId)
    const [header, ...rows] = csv.split('\n')
    expect(header).toBe('Fair,Bill book,Bill number,Date,Payment mode,Gross MRP (₹),Net sale (₹),Refunds (₹),Status')
    expect(rows).toContain('Fair A,A,40,2026-12-20,split,220.00,198.00,0.00,posted')
    expect(rows).toContain('Fair A,A,11,2026-12-19,cash,220.00,198.00,0.00,posted')
    expect(rows.some((row) => row.includes('Fair B'))).toBe(false)

    const statement = await new ReportService(repository).partnerStatement(shop.creatorId)
    const statementCsv = partnerStatementCsv(statement)
    expect(statementCsv.split('\n')[0]).toBe('Date,Fair,Description,Amount (₹),Balance (₹)')
    expect(statementCsv).not.toMatch(/\d{5}/)
  })

  it('summarises a fair close for printing', async () => {
    const stock = await new InventoryService(repository).availableStock(shop.fairAId)
    const close = await new FairCloseService(repository).closeFair(shop.fairAId, shop.fairBId, '2026-12-21', 'Fair over',
      Object.entries(stock).map(([bookSupplyId, quantity]) => bookSupplyId === shop.supplyId
        ? { bookSupplyId, returned: 1, carried: quantity - 2, damaged: 1, missing: 0 }
        : { bookSupplyId, returned: quantity, carried: 0, damaged: 0, missing: 0 }))
    const summary = await new ReportService(repository).fairCloseSummary(close.id)
    expect(summary.fairName).toBe('Fair A')
    expect(summary.nextFairName).toBe('Fair B')
    expect(summary.rows.find((row) => row.title === 'Test Book')).toMatchObject({ returned: 1, carried: 2, damaged: 1, missing: 0 })
    expect(summary.sales).toMatchObject({ billCount: 1, booksSold: 1, netSalePaise: 19800 })
  })

  it('gives Home a snapshot of each active fair: today’s bills and books, and low stock', async () => {
    await new SettingsService(repository).save({ lowStockThreshold: 2 })
    await new SalesService(repository).saveSale({
      fairId: shop.fairAId, billBookCode: 'A', billNumber: '50', businessDate: '2026-12-20', lines: [testBookLine(2)], paymentMode: 'cash',
    })
    const snapshot = await new ReportService(repository).homeSnapshot('2026-12-20')
    const fairA = snapshot.find((item) => item.fair.id === shop.fairAId)!
    expect(fairA).toMatchObject({ billsToday: 1, booksToday: 2 })
    expect(fairA.lowStock.map((item) => [item.title, item.quantity])).toEqual([['Test Book', 2]])
    expect(snapshot.find((item) => item.fair.id === shop.fairBId)).toMatchObject({ billsToday: 0, booksToday: 0, lowStock: [] })
  })
})

describe('Low-stock threshold per supply', () => {
  it('can be set on a supply and is validated', async () => {
    const books = new BookService(repository)
    const supply = (await books.list()).supplies.find((item) => item.id === shop.supplyId)!
    const base = { supplyId: supply.id, bookId: supply.bookId, settlementPartnerId: supply.settlementPartnerId, mrpPaise: supply.mrpPaise, salePricePaise: supply.salePricePaise!, storeShareBps: supply.storeShareBps, priceEffectiveDate: supply.effectiveDate, correctionReason: 'Alert level' }
    await books.updateSupply({ ...base, lowStockThreshold: 6 })
    expect((await books.list()).supplies.find((item) => item.id === shop.supplyId)?.lowStockThreshold).toBe(6)
    await expect(books.updateSupply({ ...base, lowStockThreshold: -1 })).rejects.toThrow('Low-stock')
  })
})

describe('Offline update prompt', () => {
  it('asks before swapping in a new version instead of updating automatically', () => {
    const config = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8')
    expect(config).toContain("registerType: 'prompt'")
  })
})

describe('Review fixes', () => {
  it('counts books sold today on Home net of returns', async () => {
    const bill = await new SalesService(repository).saveSale({
      fairId: shop.fairAId, billBookCode: 'A', billNumber: '80', businessDate: '2026-12-20', lines: [testBookLine(3)], paymentMode: 'cash',
    })
    const [line] = await linesOf(bill.id)
    await new SalesService(repository).returnBooks({ billId: bill.id, businessDate: '2026-12-20', items: [{ salesLineId: line.id, quantity: 3 }], refundMode: 'cash', reason: 'Changed mind' })
    const fairA = (await new ReportService(repository).homeSnapshot('2026-12-20')).find((item) => item.fair.id === shop.fairAId)!
    expect(fairA.booksToday).toBe(0)
  })

  it('does not flag books that are no longer sold as low stock', async () => {
    await new SettingsService(repository).save({ lowStockThreshold: 10 })
    const rows = await new ReportService(repository).stockReport(shop.fairAId)
    expect(rows.find((row) => row.bookSupplyId === shop.oldSupplyId)?.low).toBe(false)
  })

  it('treats a PIN hash without its salt as no PIN, so Finance cannot be locked for good', async () => {
    await repository.put({ type: 'Settings', id: 'app', key: 'app', value: { ...DEFAULT_SETTINGS, pinHash: 'abc', pinSalt: null }, updatedAt: '' })
    expect(await new SettingsService(repository).hasPin()).toBe(false)
  })

  it('falls back to defaults for out-of-range settings read from a restored backup', async () => {
    await repository.put({ type: 'Settings', id: 'app', key: 'app', value: { ...DEFAULT_SETTINGS, shopName: ' ', lowStockThreshold: -3, backupReminderDays: 1.5, defaultStoreShareBps: 4000 }, updatedAt: '' })
    expect(await new SettingsService(repository).get()).toMatchObject({
      shopName: DEFAULT_SETTINGS.shopName, lowStockThreshold: DEFAULT_SETTINGS.lowStockThreshold, backupReminderDays: DEFAULT_SETTINGS.backupReminderDays, defaultStoreShareBps: 4000,
    })
  })

  it('rejects an unknown refund mode', async () => {
    const bill = await sellThree()
    const [line] = await linesOf(bill.id)
    await expect(new SalesService(repository).returnBooks({
      billId: bill.id, businessDate: '2026-12-20', items: [{ salesLineId: line.id, quantity: 1 }], refundMode: 'card' as 'cash', reason: 'Torn',
    })).rejects.toThrow('Refund must be cash or online')
  })

  it('defuses cells that start with a tab or carriage return', () => {
    expect(toCsv([['\t=1+1', '\r=1']])).toBe("'\t=1+1,\"'\r=1\"")
  })
})
