// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import App from '../src/App'
import { hashToRoute } from '../src/domain/routes'
import { SalesService } from '../src/services/transactions'
import { repository, seedShop, type SeededShop } from './uiSeed'

let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  window.location.hash = '#/inventory'
  useAppStore.setState({ destination: 'inventory', inventoryTab: 'stock', storageProtection: 'checking', lastBackupAt: null })
  shop = await seedShop()
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

async function openStock() {
  render(<App />)
  const fair = await screen.findByLabelText('Fair')
  await within(fair).findByRole('option', { name: 'Fair A' })
  fireEvent.change(fair, { target: { value: shop.fairAId } })
  return await screen.findByRole('table', { name: 'Stock by book' })
}

describe('Inventory → Stock', () => {
  it('opens Inventory on Stock', () => {
    expect(hashToRoute('#/inventory').inventoryTab).toBe('stock')
  })

  it('shows each book’s copies received, sold and left, and the fair totals', async () => {
    const table = await openStock()
    const row = (await within(table).findByText('Test Book')).closest('tr') as HTMLElement
    // Seed: 5 received of each of 3 books (one inactive), one bill of 1 copy.
    await waitFor(() => expect(within(row).getAllByRole('cell').slice(1, 4).map((cell) => cell.textContent)).toEqual(['5', '1', '4']))
    const totals = screen.getByRole('group', { name: 'Fair totals' })
    expect(within(totals).getByText('Received').nextSibling?.textContent).toBe('15')
    expect(within(totals).getByText('Sold').nextSibling?.textContent).toBe('1')
    expect(within(totals).getByText('Left').nextSibling?.textContent).toBe('14')
  })

  it('tapping a book shows it day by day', async () => {
    await new SalesService(repository).saveSale({
      fairId: shop.fairAId, billBookCode: 'A', billNumber: '30', businessDate: '2026-12-20', paymentMode: 'cash',
      lines: [{ bookSupplyId: shop.supplyId, quantity: 2, mrpUnitPaise: 22000, saleUnitPaise: 19800 }],
    })
    const table = await openStock()
    fireEvent.click(await within(table).findByRole('button', { name: 'Show Test Book day by day' }))
    const days = await screen.findByRole('table', { name: 'Test Book day by day' })
    const rows = within(days).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((cell) => cell.textContent))
    expect(rows.at(-2)).toEqual(['2026-12-19', '5', '1', '4'])
    expect(rows.at(-1)).toEqual(['2026-12-20', '0', '2', '2'])
  })

  it('lists the whole fair day by day', async () => {
    await openStock()
    const days = await screen.findByRole('table', { name: 'Fair day by day' })
    expect(await within(days).findByText('2026-12-19')).toBeTruthy()
  })

  it('marks sold-out and low books, and finds books by search', async () => {
    await new SalesService(repository).saveSale({
      fairId: shop.fairAId, billBookCode: 'A', billNumber: '31', businessDate: '2026-12-20', paymentMode: 'cash',
      lines: [{ bookSupplyId: shop.supplyId, quantity: 4, mrpUnitPaise: 22000, saleUnitPaise: 19800 }],
    })
    const table = await openStock()
    expect(await within(table).findByText('Sold out')).toBeTruthy()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Publisher' } })
    await waitFor(() => expect(within(table).queryByText('Test Book')).toBeNull())
    expect(within(table).getByText('Publisher Book')).toBeTruthy()
  })
})
