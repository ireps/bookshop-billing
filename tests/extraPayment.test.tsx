// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import { SalesService } from '../src/services/transactions'
import { FinancialService, ReconciliationService } from '../src/services/finance'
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
  const lines = (await repository.getAll('SalesLine') as Rec<'SalesLine'>[]).filter((line) => line.billId === found.id)
  return { bill: found, payments, ledger, lines }
}
const paid = (payments: Rec<'Payment'>[], mode: string) => payments.filter((payment) => payment.paymentMode === mode).reduce((sum, payment) => sum + payment.amountPaise, 0)


describe('Customer paid more (service)', () => {
  it('records the extra; payments add up to the total plus the extra; partners are paid as usual', async () => {
    await sale({ overPaidPaise: 200 })
    const { bill, payments, lines } = await saved('12')
    expect(bill.overPaidPaise).toBe(200)
    expect(bill.netSalePaise).toBe(19800)
    expect(paid(payments, 'cash')).toBe(20000)
    expect(lines[0].partnerEarningsPaise).toBe(8800)
  })

  it('split payments may add up to more than the total', async () => {
    await sale({ overPaidPaise: 200, paymentMode: 'split', cashPaise: 10000, onlinePaise: 10000 })
    expect((await saved('12')).bill.overPaidPaise).toBe(200)
  })

  it('refuses paid more together with paid less, or payments that don’t match', async () => {
    await expect(sale({ overPaidPaise: 200, shortPaidPaise: 100 })).rejects.toThrow('A bill can’t be paid both less and more')
    await expect(sale({ overPaidPaise: 200, paymentMode: 'split', cashPaise: 10000, onlinePaise: 9000 })).rejects.toThrow(/extra/)
  })
})

describe('Customer paid more in Finance and the cash check', () => {
  it('the cash check expects the extra cash too', async () => {
    await sale({ overPaidPaise: 200 })
    const closing = await new ReconciliationService(repository).closeDay({ fairId: shop.fairAId, businessDate: '2026-12-20', openingFloatPaise: 0, reason: '' }, 20000)
    expect(closing.differencePaise).toBe(0)
  })

  it('the summary adds the extra to the operating result', async () => {
    const before = await new FinancialService(repository).salesSummary(shop.fairAId)
    await sale({ overPaidPaise: 200 })
    const after = await new FinancialService(repository).salesSummary(shop.fairAId)
    expect(after.overPaidPaise).toBe(200)
    expect(after.operatingResultPaise - before.operatingResultPaise).toBe(19800 - 8800 + 200)
  })

  it('the finance overview counts it as collected and as profit', async () => {
    const { FinanceReportService } = await import('../src/services/financeReports')
    const service = new FinanceReportService(repository)
    const before = (await service.build(shop.fairAId)).sales
    await sale({ overPaidPaise: 200 })
    const after = (await service.build(shop.fairAId)).sales
    expect(after.overPaidPaise).toBe(200)
    expect(after.collectedPaise - before.collectedPaise).toBe(20000)
    expect(after.resultPaise - before.resultPaise).toBe(19800 - 8800 + 200)
    const day = (await service.build(shop.fairAId)).days.find((item) => item.date === '2026-12-20')!
    expect(day.extraPaise).toBe(200)
  })

  it('a return never refunds the extra', async () => {
    await sale({ overPaidPaise: 200 })
    const { bill, lines } = await saved('12')
    const done = await sales.returnBooks({ billId: bill.id, businessDate: '2026-12-20', reason: 'Wrong book', refundMode: 'cash', items: [{ salesLineId: lines[0].id, quantity: 1 }] })
    expect(done.refundPaise).toBe(19800)
  })
})

describe('Till: customer paid more', () => {
  async function openTillWithBook() {
    render(<Sales />)
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
    fireEvent.click(await screen.findByRole('button', { name: 'Add Test Book to the bill' }))
    return screen.getByRole('region', { name: 'Bill' })
  }

  it('cash: enter what was received, see the extra, and save', async () => {
    const bill = await openTillWithBook()
    fireEvent.click(within(bill).getByRole('button', { name: 'Customer paid more' }))
    fireEvent.change(within(bill).getByLabelText('Amount received (₹)'), { target: { value: '200' } })
    expect(within(bill).getByText('₹2.00 extra · store gain')).toBeTruthy()
    fireEvent.click(within(bill).getByRole('button', { name: /^Save bill/ }))
    await waitFor(async () => expect((await saved('12')).bill?.overPaidPaise).toBe(200))
    expect(paid((await saved('12')).payments, 'cash')).toBe(20000)
  })

  it('needs an amount more than the total; paid less and paid more are exclusive', async () => {
    const bill = await openTillWithBook()
    fireEvent.click(within(bill).getByRole('button', { name: 'Customer paid more' }))
    fireEvent.change(within(bill).getByLabelText('Amount received (₹)'), { target: { value: '198' } })
    expect(within(bill).getByText(/more than ₹198.00/)).toBeTruthy()
    fireEvent.click(within(bill).getByRole('button', { name: 'Customer paid less' }))
    expect(within(bill).getByRole('button', { name: 'Customer paid more' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('split: the parts can add up to more than the total', async () => {
    const bill = await openTillWithBook()
    fireEvent.click(within(bill).getByRole('button', { name: 'Split' }))
    fireEvent.click(within(bill).getByRole('button', { name: 'Customer paid more' }))
    fireEvent.change(within(bill).getByLabelText('Cash part (₹)'), { target: { value: '100' } })
    fireEvent.change(within(bill).getByLabelText('Online part (₹)'), { target: { value: '100' } })
    expect(within(bill).getByText('₹2.00 extra · store gain')).toBeTruthy()
    fireEvent.click(within(bill).getByRole('button', { name: /^Save bill/ }))
    await waitFor(async () => expect((await saved('12')).bill?.overPaidPaise).toBe(200))
  })

  it('editing a bill paid more opens with the amount received', async () => {
    await sale({ overPaidPaise: 200 })
    render(<Sales />)
    fireEvent.click(await screen.findByRole('button', { name: /Edit last bill/ }))
    const bill = screen.getByRole('region', { name: 'Bill' })
    await waitFor(() => expect((within(bill).getByLabelText('Amount received (₹)') as HTMLInputElement).value).toBe('200.00'))
    expect(within(bill).getByText('₹2.00 extra · store gain')).toBeTruthy()
  })
})

describe('Bills: paid more', () => {
  it('shows the extra on the bill', async () => {
    await sale({ overPaidPaise: 200 })
    render(<Bills />)
    expect(await screen.findByText('Extra ₹2.00')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open bill A · 12' }))
    expect(await screen.findByText('Paid ₹2.00 extra · store gain')).toBeTruthy()
  })
})
