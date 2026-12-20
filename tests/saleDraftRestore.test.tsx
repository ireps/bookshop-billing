// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
  fireEvent.change(screen.getByLabelText('Search book or artist'), { target: { value: 'test book' } })
  fireEvent.click(await screen.findByRole('button', { name: /Test Book/ }))
}

describe('Unsaved bill after the app closes', () => {
  it('does not bring back a fair that closed in the meantime', async () => {
    render(<Sales />)
    const fairSelect = await screen.findByLabelText('Fair') as HTMLSelectElement
    await waitFor(() => expect(fairSelect.querySelectorAll('option').length).toBeGreaterThan(1))
    fireEvent.change(fairSelect, { target: { value: shop.fairBId } })
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('23'))
    await addTestBook()
    expect((await screen.findByRole('button', { name: /View cart/ })).textContent).toContain('1 book')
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
    expect(screen.getByRole('button', { name: /View cart/ }).textContent).toContain('2 books')
    cleanup()
    render(<Sales />)
    const cart = await screen.findByRole('button', { name: /View cart/ })
    expect(cart.textContent).toContain('2 books')
    expect(screen.getByText(/brought back the bill you hadn’t saved/)).toBeTruthy()
    expect((screen.getByLabelText('Fair') as HTMLSelectElement).value).toBe(shop.fairAId)
  })

  it('forgets the bill once it is saved or cleared', async () => {
    await renderSalesForFairA()
    await addTestBook()
    fireEvent.click(screen.getByRole('button', { name: /View cart/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue to checkout' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save & next bill' }))
    await screen.findByText(/Bill 12 saved/)
    cleanup()
    render(<Sales />)
    await screen.findByLabelText('Fair')
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(screen.queryByRole('button', { name: /View cart/ })).toBeNull()
    expect(screen.queryByText(/brought back/)).toBeNull()
  })
})
