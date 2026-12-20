// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import Sales from '../src/features/Sales'
import type { EntityEnvelope } from '../src/types/domain'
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

async function renderSalesForFairA() {
  render(<Sales />)
  const fairSelect = await screen.findByLabelText('Fair') as HTMLSelectElement
  await waitFor(() => expect(fairSelect.querySelectorAll('option').length).toBeGreaterThan(1))
  fireEvent.change(fairSelect, { target: { value: shop.fairAId } })
  await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
}

async function addTestBook() {
  fireEvent.click(await screen.findByRole('button', { name: 'Add Test Book to the bill' }))
}
const bill = () => screen.getByRole('region', { name: 'Bill' })

describe('Unsaved bill after the app closes', () => {
  it('does not bring back a fair that closed in the meantime', async () => {
    render(<Sales />)
    const fairSelect = await screen.findByLabelText('Fair') as HTMLSelectElement
    await waitFor(() => expect(fairSelect.querySelectorAll('option').length).toBeGreaterThan(1))
    fireEvent.change(fairSelect, { target: { value: shop.fairBId } })
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('23'))
    await addTestBook()
    expect((await within(bill()).findByLabelText('Copies of Test Book')).textContent).toBe('1')
    cleanup()
    const fairB = (await repository.getAll('Fair') as Extract<EntityEnvelope, { type: 'Fair' }>[]).find((fair) => fair.id === shop.fairBId)!
    await repository.put({ ...fairB, status: 'closed' }, fairB.id)
    render(<Sales />)
    expect(await screen.findByText(/brought back the bill you hadn’t saved/)).toBeTruthy()
    await waitFor(() => expect((screen.getByLabelText('Fair') as HTMLSelectElement).value).toBe(shop.fairAId))
  })

  it('brings back the books in the cart and says so', async () => {
    await renderSalesForFairA()
    await addTestBook()
    await addTestBook()
    expect(within(bill()).getByLabelText('Copies of Test Book').textContent).toBe('2')
    cleanup()
    render(<Sales />)
    const copies = await within(await screen.findByRole('region', { name: 'Bill' })).findByLabelText('Copies of Test Book')
    expect(copies.textContent).toBe('2')
    expect(screen.getByText(/brought back the bill you hadn’t saved/)).toBeTruthy()
    expect((screen.getByLabelText('Fair') as HTMLSelectElement).value).toBe(shop.fairAId)
  })

  it('forgets the bill once it is saved or cleared', async () => {
    await renderSalesForFairA()
    await addTestBook()
    fireEvent.click(within(bill()).getByRole('button', { name: /^Save bill/ }))
    await screen.findByText(/Bill 12 saved/)
    cleanup()
    render(<Sales />)
    await screen.findByLabelText('Fair')
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(screen.queryByLabelText('Copies of Test Book')).toBeNull()
    expect(screen.queryByText(/brought back/)).toBeNull()
  })
})
