// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import Bills from '../src/features/Bills'
import { SalesService } from '../src/services/transactions'
import { repository, seedShop, type SeededShop } from './uiSeed'

let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  useAppStore.setState({ destination: 'bills', billsFlaggedOnly: false })
  shop = await seedShop()
  // A·11 (seed): Test Book (Creator One). A·30: Publisher Book. A·31: both books, 2 copies of Test Book.
  const sales = new SalesService(repository)
  const base = { fairId: shop.fairAId, billBookCode: 'A', businessDate: '2026-12-19', paymentMode: 'cash' as const }
  await sales.saveSale({ ...base, billNumber: '30', lines: [{ bookSupplyId: shop.publisherSupplyId, quantity: 1, mrpUnitPaise: 30000, saleUnitPaise: 27000 }] })
  await sales.saveSale({ ...base, billNumber: '31', lines: [
    { bookSupplyId: shop.supplyId, quantity: 2, mrpUnitPaise: 22000, saleUnitPaise: 19800 },
    { bookSupplyId: shop.publisherSupplyId, quantity: 1, mrpUnitPaise: 30000, saleUnitPaise: 27000 },
  ] })
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

const shownBills = () => within(screen.getByRole('table', { name: 'Bills' })).getAllByRole('button', { name: /^Open bill / }).map((button) => button.getAttribute('aria-label')).sort()

describe('Bills: filter by creator and book', () => {
  it('shows only bills with that creator’s books, and how many copies', async () => {
    render(<Bills />)
    const creator = await screen.findByLabelText('Creator')
    await within(creator).findByRole('option', { name: 'Publisher Co' })
    fireEvent.change(creator, { target: { value: shop.publisherId } })
    await waitFor(() => expect(shownBills()).toEqual(['Open bill A · 30', 'Open bill A · 31']))
    expect(screen.getByText('2 bills · 2 copies of Publisher Co’s books · ₹540.00')).toBeTruthy()
  })

  it('narrows to one book; the book list follows the creator', async () => {
    render(<Bills />)
    const creator = await screen.findByLabelText('Creator')
    await within(creator).findByRole('option', { name: 'Creator One' })
    fireEvent.change(creator, { target: { value: shop.creatorId } })
    const book = screen.getByLabelText('Book') as HTMLSelectElement
    expect([...book.options].map((option) => option.text)).not.toContain('Publisher Book')
    fireEvent.change(book, { target: { value: shop.bookId } })
    await waitFor(() => expect(shownBills()).toEqual(['Open bill A · 11', 'Open bill A · 22', 'Open bill A · 31']))
    // A · 22 is at Fair B; picking Fair A as well narrows it.
    expect(screen.getByText('3 bills · 4 copies of Test Book · ₹792.00')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Fair'), { target: { value: shop.fairAId } })
    await waitFor(() => expect(screen.getByText('2 bills · 3 copies of Test Book · ₹594.00')).toBeTruthy())
  })

  it('a book can be picked without a creator, and clearing the creator keeps the book only if it fits', async () => {
    render(<Bills />)
    const book = await screen.findByLabelText('Book') as HTMLSelectElement
    await within(book).findByRole('option', { name: 'Publisher Book' })
    fireEvent.change(book, { target: { value: shop.publisherBookId } })
    await waitFor(() => expect(shownBills()).toEqual(['Open bill A · 30', 'Open bill A · 31']))
    fireEvent.change(screen.getByLabelText('Creator'), { target: { value: shop.creatorId } })
    await waitFor(() => expect(book.value).toBe(''))
  })
})
