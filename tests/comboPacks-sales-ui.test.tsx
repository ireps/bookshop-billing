// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../src/db/database'
import { ComboPackService } from '../src/services/comboPacks'
import { DeletionService } from '../src/services/deletion'
import Sales from '../src/features/Sales'
import { repository, seedShop, type SeededShop } from './uiSeed'
import type { EntityEnvelope } from '../src/types/domain'

let shop: SeededShop

async function makePack(active: boolean) {
  return new ComboPackService(repository).create({
    name: 'Duo', pricePaise: 40000, active,
    items: [
      { bookSupplyId: shop.supplyId, packShareBps: 5000, storeShareBps: 4000 },
      { bookSupplyId: shop.publisherSupplyId, packShareBps: 5000, storeShareBps: 2000 },
    ],
  })
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  window.location.hash = ''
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

async function saveTwoDuos() {
  await renderSalesForFairA()
  const tile = await screen.findByRole('button', { name: 'Add Duo combo pack' })
  expect(tile.textContent).toContain('Save ₹120.00')
  fireEvent.click(tile)
  fireEvent.click(screen.getByRole('button', { name: 'Add Duo combo pack' }))
  const bill = screen.getByRole('region', { name: 'Bill' })
  expect(within(bill).getByLabelText('Copies of Duo').textContent).toBe('2')
  expect(within(bill).getByText('Test Book, Publisher Book')).toBeTruthy()
  expect(within(bill).getAllByText('₹800.00').length).toBeGreaterThan(0)
  expect(within(bill).queryByLabelText('Combo pack price (optional)')).toBeNull()
  expect(within(bill).getByText(/Each combo pack’s price is split between its books/)).toBeTruthy()
  expect(screen.queryByText(/The combo price is split/)).toBeNull()
  fireEvent.click(within(bill).getByRole('button', { name: 'Save bill · ₹800.00' }))
  await screen.findByText(/Bill 12 saved/)
}

describe('Sales combo packs', () => {
  it('sells saved packs and stores them on the bill', async () => {
    await makePack(true)
    await saveTwoDuos()
    const bills = (await repository.getAll('SalesBill')) as Extract<EntityEnvelope, { type: 'SalesBill' }>[]
    const bill = bills.find((entry) => entry.billNumber === '12')!
    expect(bill.netSalePaise).toBe(80000)
    const lines = ((await repository.getAll('SalesLine')) as Extract<EntityEnvelope, { type: 'SalesLine' }>[]).filter((line) => line.billId === bill.id)
    expect(lines).toHaveLength(2)
    expect(lines.every((line) => line.comboPackId)).toBe(true)
  })

  it('disables a pack whose book is inactive and says which book', async () => {
    await makePack(true)
    await new DeletionService(repository).deactivate('BookSupply', shop.publisherSupplyId)
    await renderSalesForFairA()
    const tile = await screen.findByRole('button', { name: 'Add Duo combo pack' }) as HTMLButtonElement
    expect(tile.disabled).toBe(true)
    expect(tile.textContent).toContain('Publisher Book is inactive')
  })

  it('does not show an inactive pack', async () => {
    await makePack(false)
    await renderSalesForFairA()
    expect(screen.queryByRole('button', { name: 'Add Duo combo pack' })).toBeNull()
    expect(screen.queryByText('Combo packs')).toBeNull()
  })

  it('edits a saved pack bill with the pack in the cart, not the books', async () => {
    await makePack(true)
    await saveTwoDuos()
    const row = await waitFor(() => {
      const found = [...document.querySelectorAll('.bill-row')].find((entry) => entry.textContent?.includes('A · 12'))
      expect(found).toBeTruthy()
      return found as HTMLElement
    })
    fireEvent.click(within(row).getByRole('button', { name: 'Open bill A · 12' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit bill' }))
    const bill = screen.getByRole('region', { name: 'Bill' })
    expect((await within(bill).findByLabelText('Copies of Duo')).textContent).toBe('2')
    expect(within(bill).getAllByRole('listitem')).toHaveLength(1)
    expect(screen.queryByLabelText('Remove one Test Book')).toBeNull()
    expect(screen.getByLabelText('More Duo')).toBeTruthy()
  })

  it('shows the price a pack was sold at when its bill is edited after the pack changes', async () => {
    const pack = await makePack(true)
    await saveTwoDuos()
    await new ComboPackService(repository).update({ ...pack, pricePaise: 30000 }, 'Cheaper now')
    const row = await waitFor(() => {
      const found = [...document.querySelectorAll('.bill-row')].find((entry) => entry.textContent?.includes('A · 12'))
      expect(found).toBeTruthy()
      return found as HTMLElement
    })
    fireEvent.click(within(row).getByRole('button', { name: 'Open bill A · 12' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit bill' }))
    const bill = screen.getByRole('region', { name: 'Bill' })
    await within(bill).findByLabelText('More Duo')
    expect((within(bill).getByLabelText('Price of Duo (₹ each)') as HTMLInputElement).value).toBe('400.00')
  })
})
