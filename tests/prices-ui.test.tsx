// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import { BookService } from '../src/services/masterData'
import type { EntityEnvelope } from '../src/types/domain'
import App from '../src/App'
import { repository, seedShop, type SeededShop } from './uiSeed'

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
  await new Promise((resolve) => setTimeout(resolve, 20))
})

async function openPrices() {
  window.location.hash = '#/partners'
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Prices' }))
}

describe('Prices tab', () => {
  it('lists every dated price of a line', async () => {
    await new BookService(repository).createSupply({ bookId: shop.bookId, settlementPartnerId: shop.creatorId, mrpPaise: 25000, effectiveDate: '2027-01-01', active: true })
    await openPrices()
    const entry = (await screen.findByText(/^Test Book · Creator One/)).closest('.supply-entry') as HTMLElement
    expect(within(entry).getByText('From 2026-01-01: MRP ₹220.00 · Sale ₹198.00')).toBeTruthy()
    expect(within(entry).getByText('From 2027-01-01: MRP ₹250.00 · Sale ₹225.00')).toBeTruthy()
  })

  it('offers to merge two lines for the same book and supplier', async () => {
    const duplicate: Extract<EntityEnvelope, { type: 'BookSupply' }> = {
      type: 'BookSupply', id: 'dup', bookId: shop.bookId, settlementPartnerId: shop.creatorId, mrpPaise: 24000, salePricePaise: 21600,
      priceHistory: [{ effectiveDate: '2026-12-01', mrpPaise: 24000, salePricePaise: 21600 }], effectiveDate: '2026-12-01', active: true, updatedAt: '',
    }
    await repository.put(duplicate, duplicate.id)
    await openPrices()
    const merge = await screen.findAllByRole('button', { name: 'Merge the other Test Book · Creator One line into this one' })
    fireEvent.click(merge[0])
    expect(await screen.findByText('Price lines merged.')).toBeTruthy()
    await waitFor(async () => expect((await repository.getAll('BookSupply')).filter((item) => item.type === 'BookSupply' && item.bookId === shop.bookId)).toHaveLength(1))
  })
})

describe('Receive and stock count', () => {
  it('shows the current price on each book card', async () => {
    window.location.hash = '#/inventory'
    render(<App />)
    const fair = await screen.findByLabelText('Fair') as HTMLSelectElement
    await waitFor(() => expect(fair.querySelectorAll('option').length).toBeGreaterThan(1))
    fireEvent.change(fair, { target: { value: shop.fairAId } })
    fireEvent.click(await screen.findByRole('button', { name: /^Creator One/ }))
    const input = await screen.findByLabelText('Quantity received of Test Book from Creator One')
    expect(within(input.closest('.tap-quantity') as HTMLElement).getByText(/MRP ₹220\.00/)).toBeTruthy()
  })
})
