// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import Inventory from '../src/features/Inventory'
import Finance from '../src/features/Finance'
import { InventoryService } from '../src/services/transactions'
import type { EntityEnvelope } from '../src/types/domain'
import { repository, seedShop, type SeededShop } from './uiSeed'

let shop: SeededShop
type BookSupply = Extract<EntityEnvelope, { type: 'BookSupply' }>

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  useAppStore.setState({ destination: 'inventory', inventoryTab: 'postings' })
  shop = await seedShop()
  localStorage.setItem('onlycartoons.currentFair', shop.fairAId)
  // A second, older price line for the same book and supplier, as left over from before prices were dated.
  const original = (await repository.getAll('BookSupply') as BookSupply[]).find((supply) => supply.id === shop.supplyId)!
  await repository.put({ ...original, id: 'legacy-line', mrpPaise: 25000, salePricePaise: 22500, priceHistory: undefined, effectiveDate: '2026-02-01' }, 'legacy-line')
  await new InventoryService(repository).receive(shop.fairAId, '2026-12-20', [
    { bookSupplyId: shop.supplyId, quantity: 3 }, { bookSupplyId: 'legacy-line', quantity: 4 },
  ])
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

describe('received stock postings', () => {
  it('names each line by price and counts books and copies', async () => {
    render(<Inventory />)
    expect(await screen.findByText('Test Book · MRP ₹220.00 · price line 1 of 2 · 3 copies')).toBeTruthy()
    expect(screen.getByText('Test Book · MRP ₹250.00 · price line 2 of 2 · 4 copies')).toBeTruthy()
    expect(screen.getByText('2 lines · 7 copies')).toBeTruthy()
    expect(screen.getByText('1 line · 5 copies')).toBeTruthy()
    expect(screen.queryByText(/supply lines/)).toBeNull()
  })

  it('labels each quantity in the edit form so duplicate lines can be told apart', async () => {
    render(<Inventory />)
    const row = (await screen.findByText('Test Book · MRP ₹250.00 · price line 2 of 2 · 4 copies')).closest('tr')!
    fireEvent.click(within(row).getByRole('button', { name: 'Edit receipt' }))
    const first = await screen.findByLabelText('Copies of Test Book, MRP ₹220.00, price line 1 of 2') as HTMLInputElement
    const second = screen.getByLabelText('Copies of Test Book, MRP ₹250.00, price line 2 of 2') as HTMLInputElement
    expect(first.value).toBe('3')
    expect(second.value).toBe('4')
    expect(screen.getByText(/Test Book has 2 price lines/)).toBeTruthy()
    // The inactive Old Book was not on this receipt, so it is not offered.
    expect(screen.queryByLabelText(/Copies of Old Book/)).toBeNull()
  })
})

describe('fair close with two price lines of one book', () => {
  it('shows the MRP on each row and in the box names', async () => {
    render(<Finance onLock={() => undefined} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Fair close' }))
    expect(await screen.findByLabelText('Returned: Test Book (MRP ₹220.00)')).toBeTruthy()
    expect(screen.getByLabelText('Returned: Test Book (MRP ₹250.00)')).toBeTruthy()
    expect(screen.getByLabelText('Returned: Publisher Book')).toBeTruthy()
  })
})
