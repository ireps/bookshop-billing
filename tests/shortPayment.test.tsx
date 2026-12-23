// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import { SalesService } from '../src/services/transactions'
import { FinancialService, ReconciliationService } from '../src/services/finance'
import { filterBills } from '../src/domain/billSearch'
import { ReportService } from '../src/services/reports'
import Bills from '../src/features/Bills'
import Sales from '../src/features/Sales'
import type { EntityEnvelope } from '../src/types/domain'
import { repository, seedShop, type SeededShop } from './uiSeed'

type Rec<K extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: K }>
const sales = new SalesService(repository)
let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  window.location.hash = ''
  useAppStore.setState({ destination: 'sales', inventoryTab: 'receive', storageProtection: 'checking', lastBackupAt: null, billsFlaggedOnly: false })
  shop = await seedShop()
  localStorage.setItem('onlycartoons.currentFair', shop.fairAId)
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

const line = () => ({ bookSupplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000, bookId: shop.bookId, creatorPartnerId: shop.creatorId, settlementPartnerId: shop.creatorId })
const sale = (extra: Partial<Parameters<SalesService['saveSale']>[0]> = {}) => sales.saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', lines: [line()], paymentMode: 'cash', ...extra })
const saved = async (number: string) => {
  const found = (await repository.getAll('SalesBill') as Rec<'SalesBill'>[]).find((item) => item.fairId === shop.fairAId && item.billNumber === number)!
  const payments = (await repository.getAll('Payment') as Rec<'Payment'>[]).filter((payment) => payment.billId === found.id)
  const ledger = (await repository.getAll('PartnerLedgerEntry') as Rec<'PartnerLedgerEntry'>[]).filter((entry) => entry.sourceId === found.id)
  return { bill: found, payments, ledger }
}
const paid = (payments: Rec<'Payment'>[], mode: string) => payments.filter((payment) => payment.paymentMode === mode).reduce((sum, payment) => sum + payment.amountPaise, 0)

describe('Short payment when saving a bill (service)', () => {
  it('cash: records the short amount on the bill and only the cash actually received', async () => {
    await sale({ shortPaidPaise: 5000 })
    const { bill, payments, ledger } = await saved('12')
    expect(bill.netSalePaise).toBe(19800)
    expect(bill.shortPaidPaise).toBe(5000)
    expect(paid(payments, 'cash')).toBe(14800)
    // Partners are paid as if the bill was paid in full: the shortfall is the store's loss.
    expect(ledger.reduce((sum, entry) => sum + entry.signedAmountPaise, 0)).toBe(8800)
  })

  it('online: the online payment is the total less the short amount', async () => {
    await sale({ paymentMode: 'online', shortPaidPaise: 800 })
    const { payments, bill } = await saved('12')
    expect(paid(payments, 'online')).toBe(19000)
    expect(bill.shortPaidPaise).toBe(800)
  })

  it('split: cash + online + short must add up to the total', async () => {
    await expect(sale({ paymentMode: 'split', cashPaise: 10000, onlinePaise: 5000 })).rejects.toThrow(/add up/)
    await sale({ paymentMode: 'split', cashPaise: 10000, onlinePaise: 5000, shortPaidPaise: 4800 })
    const { payments, bill } = await saved('12')
    expect(paid(payments, 'cash')).toBe(10000)
    expect(paid(payments, 'online')).toBe(5000)
    expect(bill.shortPaidPaise).toBe(4800)
  })

  it('a bill paid in full has no short amount, and the short amount can’t be negative or more than the total', async () => {
    await sale()
    expect((await saved('12')).bill.shortPaidPaise).toBeUndefined()
    await expect(sale({ billNumber: '13', shortPaidPaise: -1 })).rejects.toThrow(/short/i)
    await expect(sale({ billNumber: '13', shortPaidPaise: 19801 })).rejects.toThrow(/short/i)
    await expect(sale({ billNumber: '13', shortPaidPaise: 1.5 })).rejects.toThrow(/short/i)
  })

  it('editing a short bill can clear the short amount', async () => {
    await sale({ shortPaidPaise: 5000 })
    const { bill } = await saved('12')
    await sale({ editingBillId: bill.id, correctionReason: 'Customer came back and paid' })
    const after = await saved('12')
    expect(after.bill.shortPaidPaise).toBeUndefined()
    expect(paid(after.payments, 'cash')).toBe(19800)
  })
})

describe('Recording a short payment on a saved bill (service)', () => {
  it('takes it off the cash first, keeps partner earnings, and records it in the bill’s history', async () => {
    await sale({ paymentMode: 'split', cashPaise: 3000, onlinePaise: 16800 })
    const { bill } = await saved('12')
    await sales.recordShortPayment(bill.id, 5000, 'Miscounted the change')
    const after = await saved('12')
    expect(after.bill.shortPaidPaise).toBe(5000)
    expect(paid(after.payments, 'cash')).toBe(0)
    expect(paid(after.payments, 'online')).toBe(14800)
    expect(after.ledger.reduce((sum, entry) => sum + entry.signedAmountPaise, 0)).toBe(8800)
    const audits = (await repository.getAll('AuditLog') as Rec<'AuditLog'>[]).filter((audit) => audit.entityId === bill.id && audit.operation === 'short-payment')
    expect(audits).toHaveLength(1)
    expect(audits[0].reason).toBe('Miscounted the change')
  })

  it('adds to an earlier short amount, and can’t take more than was paid', async () => {
    await sale({ shortPaidPaise: 5000 })
    const { bill } = await saved('12')
    await sales.recordShortPayment(bill.id, 800, 'Another ₹8')
    expect((await saved('12')).bill.shortPaidPaise).toBe(5800)
    await expect(sales.recordShortPayment(bill.id, 14001, 'Too much')).rejects.toThrow(/more than/)
  })

  it('needs a reason and a positive amount', async () => {
    await sale()
    const { bill } = await saved('12')
    await expect(sales.recordShortPayment(bill.id, 100, '  ')).rejects.toThrow(/reason/i)
    await expect(sales.recordShortPayment(bill.id, 0, 'x')).rejects.toThrow(/amount/i)
  })

  it('is blocked once that day’s cash check is saved, and on void bills', async () => {
    await sale()
    const { bill } = await saved('12')
    await new ReconciliationService(repository).closeDay({ fairId: shop.fairAId, businessDate: '2026-12-20', openingFloatPaise: 0, reason: '' }, 19800)
    await expect(sales.recordShortPayment(bill.id, 100, 'x')).rejects.toThrow(/cash check/)
    const eleven = await saved('11')
    await sales.voidSale(eleven.bill.id, 'mistake')
    await expect(sales.recordShortPayment(eleven.bill.id, 100, 'x')).rejects.toThrow(/void/i)
  })
})

describe('Returns on a short-paid bill', () => {
  it('never refunds more than the customer actually paid, so a full return leaves the store even', async () => {
    const before = await new FinancialService(repository).salesSummary(shop.fairAId)
    await sale({ lines: [{ ...line(), quantity: 2 }], shortPaidPaise: 5000 })
    const { bill } = await saved('12')
    const salesLine = (await repository.getAll('SalesLine') as Rec<'SalesLine'>[]).find((item) => item.billId === bill.id)!
    const first = await sales.returnBooks({ billId: bill.id, businessDate: '2026-12-20', refundMode: 'cash', reason: 'changed mind', items: [{ salesLineId: salesLine.id, quantity: 1 }] })
    expect(first.refundPaise).toBe(19800)
    const second = await sales.returnBooks({ billId: bill.id, businessDate: '2026-12-20', refundMode: 'cash', reason: 'changed mind', items: [{ salesLineId: salesLine.id, quantity: 1 }] })
    expect(second.refundPaise).toBe(39600 - 5000 - 19800)
    const after = await new FinancialService(repository).salesSummary(shop.fairAId)
    expect(after.operatingResultPaise).toBe(before.operatingResultPaise)
  })
})

describe('Short payments in Finance and the cash check', () => {
  it('the cash check expects only the cash received', async () => {
    await sale({ shortPaidPaise: 5000 })
    const closing = await new ReconciliationService(repository).closeDay({ fairId: shop.fairAId, businessDate: '2026-12-20', openingFloatPaise: 0, reason: '' }, 14800)
    expect(closing.expectedClosingCashPaise).toBe(14800)
    expect(closing.differencePaise).toBe(0)
  })

  it('the summary shows the short total and takes it off the operating result', async () => {
    const before = await new FinancialService(repository).salesSummary(shop.fairAId)
    await sale({ shortPaidPaise: 5000 })
    const after = await new FinancialService(repository).salesSummary(shop.fairAId)
    expect(after.shortPaidPaise).toBe(5000)
    expect(after.netSalePaise - before.netSalePaise).toBe(19800)
    expect(after.operatingResultPaise - before.operatingResultPaise).toBe(19800 - 8800 - 5000)
  })

  it('the sales-by-day report shows the short amount, and its net matches cash + online', async () => {
    await sale({ shortPaidPaise: 5000 })
    const row = (await new ReportService(repository).salesByDay(shop.fairAId)).find((item) => item.date === '2026-12-20')!
    expect(row.shortPaise).toBe(5000)
    expect(row.netSalePaise - row.refundsPaise - row.shortPaise).toBe(row.cashPaise + row.onlinePaise)
  })

  it('the paid-short filter leaves out void bills', async () => {
    await sale({ shortPaidPaise: 5000 })
    await sales.voidSale((await saved('12')).bill.id, 'mistake')
    expect(filterBills(await repository.getAll('SalesBill') as Rec<'SalesBill'>[], { shortOnly: true })).toHaveLength(0)
  })

  it('void bills don’t count', async () => {
    await sale({ shortPaidPaise: 5000 })
    await sales.voidSale((await saved('12')).bill.id, 'mistake')
    expect((await new FinancialService(repository).salesSummary(shop.fairAId)).shortPaidPaise).toBe(0)
  })

  it('bills can be filtered to the short-paid ones', async () => {
    await sale({ shortPaidPaise: 5000 })
    const bills = await repository.getAll('SalesBill') as Rec<'SalesBill'>[]
    expect(filterBills(bills, { shortOnly: true }).map((bill) => bill.billNumber)).toEqual(['12'])
  })
})

describe('Till: customer paid less', () => {
  async function openTillWithBook() {
    render(<Sales />)
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
    fireEvent.click(await screen.findByRole('button', { name: 'Add Test Book to the bill' }))
    return screen.getByRole('region', { name: 'Bill' })
  }

  it('cash: enter what was received, see the short amount, and save', async () => {
    const bill = await openTillWithBook()
    fireEvent.click(within(bill).getByRole('button', { name: 'Customer paid less' }))
    const received = within(bill).getByLabelText('Amount received (₹)')
    fireEvent.change(received, { target: { value: '150' } })
    expect(within(bill).getByText('₹48.00 short · store loss')).toBeTruthy()
    fireEvent.click(within(bill).getByRole('button', { name: /^Save bill/ }))
    await waitFor(async () => expect((await saved('12')).bill?.shortPaidPaise).toBe(4800))
    expect(paid((await saved('12')).payments, 'cash')).toBe(15000)
  })

  it('needs an amount less than the total', async () => {
    const bill = await openTillWithBook()
    fireEvent.click(within(bill).getByRole('button', { name: 'Customer paid less' }))
    fireEvent.change(within(bill).getByLabelText('Amount received (₹)'), { target: { value: '198' } })
    expect(within(bill).getByText(/less than ₹198.00/)).toBeTruthy()
    expect((within(bill).getByRole('button', { name: /^Save bill/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('switching to split keeps the short payment open for the parts', async () => {
    const bill = await openTillWithBook()
    fireEvent.click(within(bill).getByRole('button', { name: 'Customer paid less' }))
    fireEvent.click(within(bill).getByRole('button', { name: 'Split' }))
    expect((within(bill).getByLabelText('Cash part (₹)') as HTMLInputElement).value).toBe('')
    expect(within(bill).getByText('Enter the cash and online parts received.')).toBeTruthy()
  })

  it('split: the parts can add up to less than the total', async () => {
    const bill = await openTillWithBook()
    fireEvent.click(within(bill).getByRole('button', { name: 'Split' }))
    fireEvent.click(within(bill).getByRole('button', { name: 'Customer paid less' }))
    fireEvent.change(within(bill).getByLabelText('Cash part (₹)'), { target: { value: '100' } })
    fireEvent.change(within(bill).getByLabelText('Online part (₹)'), { target: { value: '90' } })
    expect(within(bill).getByText('₹8.00 short · store loss')).toBeTruthy()
    fireEvent.click(within(bill).getByRole('button', { name: /^Save bill/ }))
    await waitFor(async () => expect((await saved('12')).bill?.shortPaidPaise).toBe(800))
  })

  it('editing a short bill opens with the amount received', async () => {
    await sale({ shortPaidPaise: 5000, businessDate: '2026-12-20' })
    render(<Sales />)
    fireEvent.click(await screen.findByRole('button', { name: /Edit last bill/ }))
    const bill = screen.getByRole('region', { name: 'Bill' })
    await waitFor(() => expect((within(bill).getByLabelText('Amount received (₹)') as HTMLInputElement).value).toBe('148.00'))
    expect(within(bill).getByText('₹50.00 short · store loss')).toBeTruthy()
  })
})

describe('Bills: short payments', () => {
  beforeEach(() => useAppStore.setState({ destination: 'bills' }))

  it('records a short payment from the bill’s details and shows it', async () => {
    render(<Bills />)
    fireEvent.click(await screen.findByRole('button', { name: 'Details for bill A · 11' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Record short payment' }))
    const dialog = (await screen.findAllByRole('dialog')).at(-1)!
    fireEvent.change(within(dialog).getByLabelText('Amount short (₹)'), { target: { value: '20' } })
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Miscounted' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Record short payment' }))
    await waitFor(async () => expect((await saved('11')).bill.shortPaidPaise).toBe(2000))
    expect(await screen.findByText(/Paid ₹20.00 short · store loss/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Paid short only/ }))
    await screen.findByText('1 bill')
  })
})
