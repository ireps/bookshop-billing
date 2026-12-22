// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import App from '../src/App'
import { seedShop, type SeededShop } from './uiSeed'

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

describe('Receive and stock count', () => {
  it('shows the current price on each book card', async () => {
    window.location.hash = '#/inventory/receive'
    render(<App />)
    const fair = await screen.findByLabelText('Fair') as HTMLSelectElement
    await waitFor(() => expect(fair.querySelectorAll('option').length).toBeGreaterThan(1))
    fireEvent.change(fair, { target: { value: shop.fairAId } })
    fireEvent.click(await screen.findByRole('button', { name: /^Creator One/ }))
    const input = await screen.findByLabelText('Quantity received of Test Book from Creator One')
    expect(within(input.closest('.tap-quantity') as HTMLElement).getByText(/MRP ₹220\.00/)).toBeTruthy()
  })
})
