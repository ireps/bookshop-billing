// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../src/db/database'
import { InventoryService } from '../src/services/transactions'
import { useAppStore } from '../src/stores/appStore'
import App from '../src/App'
import Sales from '../src/features/Sales'
import Toast from '../src/components/Toast'
import { focusFirstInvalid } from '../src/components/focusFirstInvalid'
import { repository, seedShop, type SeededShop } from './uiSeed'
import type { EntityEnvelope } from '../src/types/domain'

let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  window.location.hash = ''
  useAppStore.setState({ destination: 'home', inventoryTab: 'receive', storageProtection: 'checking', lastBackupAt: null })
  shop = await seedShop()
})

afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

async function renderSalesForFairA() {
  render(<Sales />)
  const fairSelect = await screen.findByLabelText('Fair') as HTMLSelectElement
  await waitFor(() => expect(fairSelect.querySelectorAll('option').length).toBeGreaterThan(1))
  fireEvent.change(fairSelect, { target: { value: shop.fairAId } })
  await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
}

const bill = () => screen.getByRole('region', { name: 'Bill' })

async function addTestBookToBill() {
  fireEvent.click(await screen.findByRole('button', { name: 'Add Test Book to the bill' }))
}

describe('Sales search and letter bar', () => {
  it('finds books by title or artist without opening cards first', async () => {
    await renderSalesForFairA()
    const search = screen.getByLabelText('Search book or artist')
    fireEvent.change(search, { target: { value: 'publisher' } })
    expect(await screen.findByRole('button', { name: /Publisher Book/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Test Book/ })).toBeNull()
    fireEvent.change(search, { target: { value: 'creator one' } })
    expect(await screen.findByRole('button', { name: /Test Book/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Publisher Book/ })).toBeNull()
  })

  it('has no A–Z letter bar; the Artists buttons narrow the books instead', async () => {
    await renderSalesForFairA()
    expect(screen.queryAllByRole('group', { name: /first letter/i })).toHaveLength(0)
    const artists = screen.getByRole('group', { name: 'Artists' })
    fireEvent.click(within(artists).getByRole('button', { name: 'Creator One' }))
    expect(await screen.findByRole('button', { name: 'Add Test Book to the bill' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Add Publisher Book to the bill' })).toBeNull()
    fireEvent.click(within(artists).getByRole('button', { name: 'All' }))
    expect(await screen.findByRole('button', { name: 'Add Publisher Book to the bill' })).toBeTruthy()
  })
})

describe('Sales checkout', () => {
  it('saves and moves on to the next bill, keeping fair, bill book and date', async () => {
    await renderSalesForFairA()
    const date = (screen.getByLabelText('Sale date') as HTMLInputElement).value
    await addTestBookToBill()
    fireEvent.click(within(bill()).getByRole('button', { name: /^Save bill/ }))
    const saved = await screen.findByText(/Bill 12 saved/)
    expect(saved.closest('.toast-region [role="status"]')).toBeTruthy()
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('13'))
    expect((screen.getByLabelText('Fair') as HTMLSelectElement).value).toBe(shop.fairAId)
    expect((screen.getByLabelText('Bill book') as HTMLSelectElement).value).toBe('A')
    expect((screen.getByLabelText('Sale date') as HTMLInputElement).value).toBe(date)
    expect(screen.queryByLabelText('Copies of Test Book')).toBeNull()
  })

  it('goes back to the current fair and today after saving an edit to an old bill', async () => {
    await renderSalesForFairA()
    fireEvent.change(screen.getByLabelText('Fair'), { target: { value: shop.fairBId } })
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('23'))
    fireEvent.change(screen.getByLabelText('Fair'), { target: { value: shop.fairAId } })
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
    const today = (screen.getByLabelText('Sale date') as HTMLInputElement).value
    fireEvent.click(screen.getByRole('button', { name: 'Open bill A · 11' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit bill' }))
    fireEvent.change(await screen.findByLabelText('Reason for correction'), { target: { value: 'Fixing payment' } })
    fireEvent.click(within(bill()).getByRole('button', { name: 'Save bill changes' }))
    expect(await screen.findByText(/Bill 11 updated/)).toBeTruthy()
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
    expect((screen.getByLabelText('Sale date') as HTMLInputElement).value).toBe(today)
    expect(today).not.toBe('2026-12-19')
  })

  it('shows change due for the cash received', async () => {
    await renderSalesForFairA()
    await addTestBookToBill()
    const received = within(bill()).getByLabelText('Customer gave (₹)')
    fireEvent.change(received, { target: { value: '500' } })
    expect(within(bill()).getByText('Change due ₹302.00')).toBeTruthy()
    fireEvent.change(received, { target: { value: '100' } })
    expect(within(bill()).getByText('₹98.00 short')).toBeTruthy()
  })

  it('shows save errors in an alert toast', async () => {
    await renderSalesForFairA()
    fireEvent.change(screen.getByLabelText('Bill number'), { target: { value: '11' } })
    await addTestBookToBill()
    fireEvent.click(within(bill()).getByRole('button', { name: /^Save bill/ }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText(/already recorded/)).toBeTruthy()
    expect(alert.closest('.toast-region')).toBeTruthy()
  })
})

describe('Void dialog', () => {
  it('voids with a preset reason instead of window.prompt', async () => {
    const prompt = vi.fn(() => null)
    Object.defineProperty(window, 'prompt', { configurable: true, value: prompt })
    await renderSalesForFairA()
    fireEvent.click(screen.getByRole('button', { name: 'More actions for bill A · 11' }))
    fireEvent.click(screen.getByRole('button', { name: 'Void' }))
    const dialog = await screen.findByRole('dialog', { name: /Void bill A · 11/ })
    const confirm = within(dialog).getByRole('button', { name: 'Void bill' }) as HTMLButtonElement
    expect(confirm.disabled).toBe(true)
    fireEvent.click(within(dialog).getByLabelText('Duplicate entry'))
    expect(confirm.disabled).toBe(false)
    fireEvent.click(confirm)
    expect(await screen.findByText(/Bill voided/)).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(prompt).not.toHaveBeenCalled()
    const audit = (await repository.getAll('AuditLog') as Extract<EntityEnvelope, { type: 'AuditLog' }>[]).find((item) => item.operation === 'void')
    expect(audit?.reason).toBe('Duplicate entry')
  })

  it('needs details for an other reason, and can be cancelled', async () => {
    await renderSalesForFairA()
    fireEvent.click(screen.getByRole('button', { name: 'More actions for bill A · 11' }))
    fireEvent.click(screen.getByRole('button', { name: 'Void' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByLabelText('Other reason'))
    const confirm = within(dialog).getByRole('button', { name: 'Void bill' }) as HTMLButtonElement
    expect(confirm.disabled).toBe(true)
    fireEvent.change(within(dialog).getByLabelText(/Details/), { target: { value: 'Typed the wrong price' } })
    expect(confirm.disabled).toBe(false)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    const bills = await repository.getAll('SalesBill') as Extract<EntityEnvelope, { type: 'SalesBill' }>[]
    expect(bills.every((bill) => bill.status === 'posted')).toBe(true)
  })
})

describe('Hash routes', () => {
  it('opens the screen named in the hash and keeps the hash in step', async () => {
    window.location.hash = '#/inventory/count'
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Post a physical count' })).toBeTruthy()

    fireEvent.click(within(screen.getByRole('complementary', { name: 'Primary navigation' })).getByRole('button', { name: 'Sales' }))
    await waitFor(() => expect(window.location.hash).toBe('#/sales'))

    window.location.hash = '#/finance'
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    expect(await screen.findByRole('heading', { name: 'Finance' })).toBeTruthy()
  })

  it('records Inventory tab changes in the hash', async () => {
    window.location.hash = '#/inventory/receive'
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Stock count' }))
    await waitFor(() => expect(window.location.hash).toBe('#/inventory/count'))
  })
})

describe('Receive', () => {
  it('accepts a typed quantity', async () => {
    window.location.hash = '#/inventory/receive'
    render(<App />)
    const fairSelect = await screen.findByLabelText('Fair') as HTMLSelectElement
    await waitFor(() => expect(fairSelect.querySelectorAll('option').length).toBeGreaterThan(1))
    fireEvent.change(fairSelect, { target: { value: shop.fairAId } })
    fireEvent.change(screen.getByLabelText('Search book or artist'), { target: { value: 'test book' } })
    const quantity = await screen.findByLabelText('Quantity received of Test Book from Creator One') as HTMLInputElement
    expect(quantity.getAttribute('inputmode')).toBe('numeric')
    fireEvent.change(quantity, { target: { value: '50' } })
    fireEvent.click(screen.getByRole('button', { name: /Save received books/ }))
    expect(await screen.findByText(/Stock receipt saved/)).toBeTruthy()
    expect((await new InventoryService(repository).availableStock(shop.fairAId))[shop.supplyId]).toBe(54)
  })
})

describe('Stock count', () => {
  it('posts the whole count in one go and explains each difference', async () => {
    window.location.hash = '#/inventory/count'
    render(<App />)
    const fairSelect = await screen.findByLabelText('Fair') as HTMLSelectElement
    await waitFor(() => expect(fairSelect.querySelectorAll('option').length).toBeGreaterThan(1))
    fireEvent.change(fairSelect, { target: { value: shop.fairAId } })
    fireEvent.change(screen.getByLabelText('Reason for stock counts'), { target: { value: 'Evening count' } })
    fireEvent.change(screen.getByLabelText('Search book or artist'), { target: { value: 'book' } })
    const testCount = await screen.findByLabelText('Counted Test Book from Creator One')
    await waitFor(() => expect((testCount as HTMLInputElement).value).toBe('4'))
    fireEvent.change(testCount, { target: { value: '2' } })
    expect(screen.getByText('2 fewer than expected')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Counted Publisher Book from Publisher Co'), { target: { value: '6' } })
    expect(screen.getByText('1 more than expected')).toBeTruthy()

    const post = screen.getAllByRole('button', { name: /Post count/ })
    expect(post).toHaveLength(1)
    fireEvent.click(post[0])
    expect(await screen.findByText(/2 counts posted/)).toBeTruthy()
    const stock = await new InventoryService(repository).availableStock(shop.fairAId)
    expect(stock[shop.supplyId]).toBe(2)
    expect(stock[shop.publisherSupplyId]).toBe(6)
  })
})

describe('Partners search', () => {
  it('filters the list by the search box', async () => {
    window.location.hash = '#/partners'
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Books & prices' }))
    const list = screen.getByRole('heading', { name: 'Books' }).closest('section')!
    await within(list).findByText('Test Book')
    fireEvent.change(screen.getByLabelText('Search book or artist'), { target: { value: 'publisher' } })
    expect(within(list).getByText('Publisher Book')).toBeTruthy()
    expect(within(list).queryByText('Test Book')).toBeNull()
  })
})

describe('Invalid fields', () => {
  it('moves focus to the first invalid field', () => {
    render(<form><input aria-label="Name" defaultValue="ok" /><input aria-label="Amount" required /></form>)
    focusFirstInvalid(document.body)
    expect(document.activeElement).toBe(screen.getByLabelText('Amount'))
  })

  it('does so within the section whose button raised the error', () => {
    const { rerender } = render(<>
      <section><input aria-label="Other form field" required /></section>
      <section><input aria-label="Amount" required /><button>Save</button></section>
      <Toast message="" error="" onDismissMessage={() => undefined} onDismissError={() => undefined} />
    </>)
    screen.getByRole('button', { name: 'Save' }).focus()
    rerender(<>
      <section><input aria-label="Other form field" required /></section>
      <section><input aria-label="Amount" required /><button>Save</button></section>
      <Toast message="" error="Enter an amount" onDismissMessage={() => undefined} onDismissError={() => undefined} />
    </>)
    expect(document.activeElement).toBe(screen.getByLabelText('Amount'))
    expect(screen.getByRole('alert').textContent).toContain('Enter an amount')
  })
})
