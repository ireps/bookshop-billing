// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import Finance from '../src/features/Finance'
import { SalesService } from '../src/services/transactions'
import { SettlementService } from '../src/services/finance'
import { repository, seedShop, type SeededShop } from './uiSeed'

let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  useAppStore.setState({ destination: 'finance' })
  shop = await seedShop()
  await new SalesService(repository).saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', lines: [{ bookSupplyId: shop.publisherSupplyId, quantity: 1, mrpUnitPaise: 30000, saleUnitPaise: 27000 }], paymentMode: 'online' })
  await new SettlementService(repository).settle({ fairId: shop.fairAId, partnerId: shop.creatorId, direction: 'paid-to-partner', amountPaise: 2000, paymentMode: 'cash', reference: '', businessDate: '2026-12-20' })
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

async function openFairA() {
  render(<Finance onLock={() => undefined} />)
  const select = await screen.findByLabelText('Active fair') as HTMLSelectElement
  await waitFor(() => expect(Array.from(select.options).some((option) => option.value === shop.fairAId)).toBe(true))
  fireEvent.change(select, { target: { value: shop.fairAId } })
  await screen.findByRole('heading', { name: 'Overview · Fair A' })
  await screen.findByText('2 bills · 2 copies sold')
}

describe('Finance reports', () => {
  it('opens on the overview: headline figures and the steps from MRP to the result', async () => {
    await openFairA()
    const summary = screen.getByRole('region', { name: 'Money summary' })
    expect(within(summary).getAllByText('₹468.00')).toHaveLength(2)
    const steps = screen.getByLabelText('Sales steps')
    expect(within(steps).getByText('₹520.00')).toBeTruthy()
    expect(within(steps).getByText('₹52.00')).toBeTruthy()
    const shares = screen.getByLabelText('Share steps')
    // OnlyCartoons keeps 50% of ₹220 MRP and 30% of ₹300 MRP.
    expect(within(shares).getAllByText('₹200.00').length).toBeGreaterThan(0)
    expect(screen.getByText('2 bills · 2 copies sold')).toBeTruthy()
  })

  it('shows a value when a bar of the chart is tapped', async () => {
    await openFairA()
    fireEvent.click(await screen.findByRole('button', { name: /^20 Dec: ₹270\.00$/ }))
    expect(screen.getByText('20 Dec: ₹270.00')).toBeTruthy()
  })

  it('lists collections day by day with cash and online', async () => {
    await openFairA()
    fireEvent.click(screen.getByRole('button', { name: 'Collections' }))
    const table = await screen.findByRole('table', { name: 'Collections by day' })
    const rows = within(table).getAllByRole('row')
    expect(rows[1].textContent).toContain('19 Dec')
    expect(rows[2].textContent).toContain('₹270.00')
    expect(rows[2].textContent).toContain('Not checked')
    const cash = screen.getByLabelText('Cash steps')
    expect(within(cash).getByText('₹178.00')).toBeTruthy()
  })

  it('shows each partner’s shares and balance', async () => {
    await openFairA()
    fireEvent.click(screen.getByRole('button', { name: 'Partner shares' }))
    const table = await screen.findByRole('table', { name: 'Partner shares' })
    const creator = within(table).getByText('Creator One').closest('tr')!
    expect(creator.textContent).toContain('₹198.00')
    expect(creator.textContent).toContain('₹110.00')
    expect(creator.textContent).toContain('₹68.00we owe')
    expect(screen.getByRole('button', { name: 'Download CSV' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Print' })).toBeTruthy()
  })

  it('lists books and combo packs', async () => {
    await openFairA()
    fireEvent.click(screen.getByRole('button', { name: 'Books & packs' }))
    const table = await screen.findByRole('table', { name: 'Books by sales' })
    expect(within(table).getByText('Publisher Book')).toBeTruthy()
    expect(screen.getByText('No combo packs sold yet.')).toBeTruthy()
  })
})

describe('Partner shares CSV', () => {
  it('downloads every partner even while a letter filter is on', async () => {
    const { partnerSharesCsv } = await import('../src/services/financeReports')
    const backup = await import('../src/services/backup')
    let saved = ''
    const spy = (await import('vitest')).vi.spyOn(backup, 'deliverBackup').mockImplementation(async (blob: Blob) => { saved = await blob.text(); return 'downloaded' })
    await openFairA()
    fireEvent.click(screen.getByRole('button', { name: 'Partner shares' }))
    await screen.findByRole('table', { name: 'Partner shares' })
    fireEvent.click(screen.getByRole('button', { name: 'C' }))
    fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }))
    await waitFor(() => expect(saved).toContain('Publisher Co'))
    expect(saved).toContain('Creator One')
    expect(partnerSharesCsv).toBeTruthy()
    spy.mockRestore()
  })
})

describe('Running totals on Collections', () => {
  it('shows sales, cash and online so far under each day', async () => {
    await openFairA()
    fireEvent.click(screen.getByRole('button', { name: 'Collections' }))
    const table = await screen.findByRole('table', { name: 'Collections by day' })
    const second = within(table).getAllByRole('row')[2]
    // 19 Dec ₹198 cash, then 20 Dec ₹270 online.
    expect(second.textContent).toContain('₹468.00 so far')
    expect(second.textContent).toContain('₹198.00 so far')
    expect(second.textContent).toContain('₹270.00 so far')
  })
})
