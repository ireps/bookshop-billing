// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../src/db/database'
import { SalesService } from '../src/services/transactions'
import { SettingsService } from '../src/services/settings'
import { FairCloseService } from '../src/services/finance'
import { InventoryService } from '../src/services/transactions'
import { useAppStore } from '../src/stores/appStore'
import { useUpdateStore } from '../src/services/appUpdate'
import { todayLocal } from '../src/domain/dates'
import App from '../src/App'
import { repository, seedShop, type SeededShop } from './uiSeed'

let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  window.location.hash = ''
  useAppStore.setState({ destination: 'home', inventoryTab: 'receive', storageProtection: 'checking', lastBackupAt: null })
  useUpdateStore.setState({ ready: false, apply: () => {} })
  shop = await seedShop()
})

afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

function open(hash: string) {
  window.location.hash = hash
  return render(<App />)
}

async function sellToday(quantity: number, billNumber = '60') {
  return new SalesService(repository).saveSale({
    fairId: shop.fairAId, billBookCode: 'A', billNumber, businessDate: todayLocal(),
    lines: [{ bookSupplyId: shop.supplyId, quantity, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000, bookId: shop.bookId, creatorPartnerId: shop.creatorId, settlementPartnerId: shop.creatorId }],
    paymentMode: 'cash',
  })
}

describe('Home dashboard', () => {
  it('shows the shop name, today’s bills and books per active fair, and low stock', async () => {
    await new SettingsService(repository).save({ shopName: 'Comic Corner', lowStockThreshold: 3 })
    await sellToday(2)
    open('#/')
    expect(await screen.findByRole('heading', { level: 1, name: 'Comic Corner' })).toBeTruthy()
    const fairA = await screen.findByRole('article', { name: 'Fair A today' })
    await waitFor(() => expect(within(fairA).getByText('1 bill today')).toBeTruthy())
    expect(within(fairA).getByText('2 books sold today')).toBeTruthy()
    expect(within(fairA).getByText('Test Book (Creator One): 2 left')).toBeTruthy()
    const fairB = screen.getByRole('article', { name: 'Fair B today' })
    expect(within(fairB).getByText('0 bills today')).toBeTruthy()
    expect(screen.getByText(/No backup yet/)).toBeTruthy()
  })

  it('reminds about a backup once it is older than the reminder setting', async () => {
    useAppStore.setState({ lastBackupAt: new Date(Date.now() - 3 * 86_400_000).toISOString() })
    localStorage.setItem('onlycartoons.lastBackupAt', new Date(Date.now() - 3 * 86_400_000).toISOString())
    open('#/')
    expect(await screen.findByText(/Time for a backup/)).toBeTruthy()
  })

  it('opens Bills from Home', async () => {
    open('#/')
    fireEvent.click(await screen.findByRole('button', { name: /Find a bill/ }))
    expect(window.location.hash).toBe('#/bills')
    expect(await screen.findByRole('heading', { level: 1, name: 'Bills' })).toBeTruthy()
  })
})

describe('Finance PIN lock', () => {
  it('hides Finance until the PIN is entered, and Lock goes back Home', async () => {
    await new SettingsService(repository).setPin('2468')
    open('#/finance')
    const pin = await screen.findByLabelText('Finance PIN')
    expect(screen.queryByRole('button', { name: 'Partner shares' })).toBeNull()
    fireEvent.change(pin, { target: { value: '1111' } })
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    expect(await screen.findByText('Wrong PIN. Try again.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Finance PIN'), { target: { value: '2468' } })
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    expect(await screen.findByRole('button', { name: 'Partner shares' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Lock Finance' }))
    await waitFor(() => expect(window.location.hash).toBe('#/'))
    fireEvent.click(screen.getByRole('button', { name: 'Finance' }))
    expect(await screen.findByLabelText('Finance PIN')).toBeTruthy()
  })

  it('opens straight away when no PIN is set', async () => {
    open('#/finance')
    expect(await screen.findByRole('button', { name: 'Partner shares' })).toBeTruthy()
    expect(screen.queryByLabelText('Finance PIN')).toBeNull()
  })
})

describe('Settings screen', () => {
  it('saves shop settings and sets a Finance PIN', async () => {
    open('#/settings')
    const shopName = await screen.findByLabelText('Shop name') as HTMLInputElement
    await waitFor(() => expect(shopName.value).toBe('OnlyCartoons'))
    fireEvent.change(shopName, { target: { value: 'Comic Corner' } })
    fireEvent.change(screen.getByLabelText('Default OnlyCartoons share (%)'), { target: { value: '40' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(await screen.findByText('Settings saved.')).toBeTruthy()
    expect(await new SettingsService(repository).get()).toMatchObject({ shopName: 'Comic Corner', defaultStoreShareBps: 4000 })
    expect(screen.getByRole('heading', { name: 'Data safety' })).toBeTruthy()

    fireEvent.change(screen.getByLabelText('New PIN'), { target: { value: '2468' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set PIN' }))
    expect(await screen.findByText('Finance PIN set.')).toBeTruthy()
    expect(await new SettingsService(repository).verifyPin('2468')).toBe(true)
  })

  it('uses the default share for new partners', async () => {
    await new SettingsService(repository).save({ defaultStoreShareBps: 4000 })
    open('#/partners')
    await screen.findByRole('button', { name: 'Open Creator One' }) // the shop defaults load with the partners
    fireEvent.click(await screen.findByRole('button', { name: 'Add partner' }))
    await waitFor(() => expect((screen.getByLabelText('OnlyCartoons share (%)') as HTMLInputElement).value).toBe('40'))
  })
})

describe('Bills screen', () => {
  it('finds a bill by number, shows its detail and returns one book', async () => {
    const bill = await sellToday(3, '70')
    open('#/bills')
    fireEvent.change(await screen.findByLabelText('Bill number'), { target: { value: '70' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Details for bill A · 70' }))
    const detail = await screen.findByRole('dialog', { name: 'Bill A · 70' })
    expect(within(detail).getByText('Test Book')).toBeTruthy()
    expect(within(detail).getByText(/Cash ₹594\.00/)).toBeTruthy()
    fireEvent.click(within(detail).getByRole('button', { name: 'Return books' }))
    fireEvent.change(within(detail).getByLabelText('Return quantity of Test Book'), { target: { value: '1' } })
    fireEvent.change(within(detail).getByLabelText('Reason for return'), { target: { value: 'Torn cover' } })
    fireEvent.click(within(detail).getByRole('button', { name: 'Save return' }))
    expect(await screen.findByText('Return saved: refund ₹198.00 in cash.')).toBeTruthy()
    expect((await new SalesService(repository).billDetail(bill.id)).returns).toHaveLength(1)
    expect(await within(screen.getByRole('dialog', { name: 'Bill A · 70' })).findByText(/Torn cover/)).toBeTruthy()
  })

  it('filters by fair', async () => {
    open('#/bills')
    await screen.findByRole('button', { name: 'Details for bill A · 22' })
    fireEvent.change(screen.getByLabelText('Fair'), { target: { value: shop.fairAId } })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Details for bill A · 22' })).toBeNull())
    expect(screen.getByRole('button', { name: 'Details for bill A · 11' })).toBeTruthy()
  })
})

describe('Reports', () => {
  it('shows a partner statement with a running balance', async () => {
    open('#/finance')
    fireEvent.click(await screen.findByRole('button', { name: 'Statements' }))
    // Finance opens on one fair; the statement here covers every fair.
    fireEvent.change(screen.getByLabelText('Active fair'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Partner statement' }))
    await screen.findByRole('option', { name: 'Creator One' })
    fireEvent.change(screen.getByLabelText('Partner'), { target: { value: shop.creatorId } })
    const table = await screen.findByRole('table', { name: 'Partner statement' })
    await waitFor(() => expect(within(table).getAllByText(/Sale: Test Book × 1/).length).toBe(2))
    expect(screen.getByRole('button', { name: 'Download CSV' })).toBeTruthy()
  })

  it('shows the books sold', async () => {
    open('#/finance')
    fireEvent.click(await screen.findByRole('button', { name: 'Statements' }))
    fireEvent.click(screen.getByRole('button', { name: 'Books sold' }))
    const table = await screen.findByRole('table', { name: 'Books sold' })
    await waitFor(() => expect(within(table).getByText('Test Book')).toBeTruthy())
  })

  it('prints a fair-close summary', async () => {
    const stock = await new InventoryService(repository).availableStock(shop.fairAId)
    await new FairCloseService(repository).closeFair(shop.fairAId, null, '2026-12-21', 'Fair over',
      Object.entries(stock).map(([bookSupplyId, quantity]) => ({ bookSupplyId, returned: quantity, carried: 0, damaged: 0, missing: 0 })))
    const print = vi.fn()
    Object.defineProperty(window, 'print', { value: print, configurable: true })
    open('#/finance')
    fireEvent.click(await screen.findByRole('button', { name: 'Statements' }))
    await screen.findByRole('option', { name: 'Fair A' })
    fireEvent.change(screen.getByLabelText('Active fair'), { target: { value: shop.fairAId } })
    fireEvent.click(screen.getByRole('button', { name: 'Fair close summary' }))
    const table = await screen.findByRole('table', { name: 'Fair close summary' })
    await waitFor(() => expect(within(table).getByText('Test Book')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Print' }))
    expect(print).toHaveBeenCalled()
  })
})

describe('Update prompt', () => {
  it('offers to reload when a new version is ready, instead of swapping it in mid-bill', async () => {
    const apply = vi.fn()
    open('#/sales')
    useUpdateStore.getState().setReady(apply)
    expect(await screen.findByText('A new version of the app is ready.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Later' }))
    await waitFor(() => expect(screen.queryByText('A new version of the app is ready.')).toBeNull())
    useUpdateStore.getState().setReady(apply)
    fireEvent.click(await screen.findByRole('button', { name: 'Reload now' }))
    expect(apply).toHaveBeenCalled()
  })
})

describe('Review fixes on screens', () => {
  it('does not save an emptied setting as zero', async () => {
    open('#/settings')
    const lowStock = await screen.findByLabelText('Low-stock alert at (copies)') as HTMLInputElement
    await waitFor(() => expect(lowStock.value).toBe('2'))
    fireEvent.change(lowStock, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(await screen.findByText('Enter a whole number from 0 to 1000')).toBeTruthy()
    expect(lowStock.getAttribute('aria-invalid')).toBe('true')
    expect((await new SettingsService(repository).get()).lowStockThreshold).toBe(2)
  })

  it('labels sales-by-day amounts as billed, with refunds separate', async () => {
    open('#/finance')
    fireEvent.click(await screen.findByRole('button', { name: 'Statements' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sales by day' }))
    const table = await screen.findByRole('table', { name: 'Sales by day' })
    expect(within(table).getByRole('columnheader', { name: 'Billed' })).toBeTruthy()
    expect(within(table).getByRole('columnheader', { name: 'Net after refunds' })).toBeTruthy()
  })
})
