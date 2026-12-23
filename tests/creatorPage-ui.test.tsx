// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import PartnersAndBooks from '../src/features/partners/Partners'
import { SettingsService } from '../src/services/settings'
import { SettlementService } from '../src/services/finance'
import { SalesService } from '../src/services/transactions'
import { repository, seedShop, type SeededShop } from './uiSeed'

let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  sessionStorage.clear()
  window.location.hash = '#/partners'
  useAppStore.getState().setDestination('partners')
  shop = await seedShop()
  localStorage.setItem('onlycartoons.currentFair', shop.fairAId)
  await new SettlementService(repository).settle({ fairId: shop.fairAId, partnerId: shop.creatorId, direction: 'paid-to-partner', amountPaise: 5000, paymentMode: 'cash', reference: 'UPI 1', businessDate: '2026-12-19' })
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 100))
})

const section = (name: string, group = 'Partner page sections') => fireEvent.click(within(screen.getByRole('group', { name: group })).getByRole('button', { name }))

async function openCreator() {
  render(<PartnersAndBooks />)
  fireEvent.click(await screen.findByRole('button', { name: 'Open Creator One' }))
  await screen.findByRole('heading', { name: 'Creator One', level: 2 })
}

describe('Creator page', () => {
  it('has its own address, so the back gesture returns to the cards', async () => {
    await openCreator()
    expect(window.location.hash).toBe(`#/partners/${shop.creatorId}`)
    useAppStore.getState().applyHash('#/partners')
    expect(await screen.findByRole('button', { name: 'Open Publisher Co' })).toBeTruthy()
    useAppStore.getState().applyHash(`#/partners/${shop.creatorId}`)
    expect(await screen.findByRole('heading', { name: 'Creator One', level: 2 })).toBeTruthy()
  })

  it('Summary shows this fair’s copies, sales and money; All fairs adds up every fair', async () => {
    await openCreator()
    const tiles = () => screen.getByLabelText('Summary figures')
    await waitFor(() => expect(within(tiles()).getByText('Sold').nextElementSibling?.textContent).toBe('1'))
    expect(within(tiles()).getByText('Net sales').nextElementSibling?.textContent).toBe('₹198.00')
    expect(within(tiles()).getByText('Earnings').nextElementSibling?.textContent).toBe('₹88.00')
    expect(within(tiles()).getByText('Balance').nextElementSibling?.textContent).toBe('Owed ₹38.00')
    fireEvent.change(screen.getByLabelText('Period'), { target: { value: 'all' } })
    await waitFor(() => expect(within(tiles()).getByText('Sold').nextElementSibling?.textContent).toBe('2'))
  })

  it('Books lists received, sold and left per book, and opens a book’s page', async () => {
    await openCreator()
    section('Books')
    const table = await screen.findByRole('table', { name: 'Creator One’s books' })
    const row = within(table).getByRole('button', { name: 'Open Test Book' }).closest('tr')!
    expect([...row.querySelectorAll('td')].slice(1, 4).map((cell) => cell.textContent)).toEqual(['5', '1', '4'])
    fireEvent.click(within(table).getByRole('button', { name: 'Open Test Book' }))
    expect(await screen.findByRole('heading', { name: 'Test Book', level: 2 })).toBeTruthy()
    expect(window.location.hash).toBe(`#/partners/book/${shop.bookId}`)
  })

  it('Sales by day and Bills show the creator’s sales; a bill opens read-only', async () => {
    await openCreator()
    section('Sales by day')
    const days = await screen.findByRole('table', { name: 'Sales by day' })
    expect(within(days).getByText('2026-12-19')).toBeTruthy()
    section('Bills')
    fireEvent.click(await screen.findByRole('button', { name: 'Open bill A · 11' }))
    expect(await screen.findByRole('dialog', { name: 'Bill A · 11' })).toBeTruthy()
  })

  it('Money shows the statement and balance; with a Finance PIN it asks for the PIN first', async () => {
    await openCreator()
    section('Money')
    expect(await screen.findByText(/Paid to partner/)).toBeTruthy()
    cleanup()
    useAppStore.getState().setDestination('partners')
    await new SettingsService(repository).setPin('2468')
    await openCreator()
    await waitFor(() => expect(within(screen.getByLabelText('Summary figures')).queryByText('Earnings')).toBeNull())
    section('Money')
    fireEvent.change(await screen.findByLabelText('Finance PIN'), { target: { value: '2468' } })
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }))
    expect(await screen.findByText(/Paid to partner/)).toBeTruthy()
  })

  it('Details & prices keeps the details form and the books with prices', async () => {
    await openCreator()
    section('Details & prices')
    expect(await screen.findByRole('region', { name: 'Details' })).toBeTruthy()
    expect(await within(screen.getByRole('region', { name: 'Books and prices' })).findByRole('heading', { name: 'Test Book', level: 3 })).toBeTruthy()
  })
  it('a partner with no books yet opens on Details & prices', async () => {
    render(<PartnersAndBooks />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add partner' }))
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'New Artist' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save partner' }))
    await screen.findByRole('heading', { name: 'New Artist', level: 2 })
    expect(await screen.findByRole('region', { name: 'Books and prices' })).toBeTruthy()
  })
  it('tapping a book in a bill on a book page closes the bill and opens that book', async () => {
    await new SalesService(repository).saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '40', businessDate: '2026-12-20', paymentMode: 'cash',
      lines: [{ bookSupplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800 }, { bookSupplyId: shop.publisherSupplyId, quantity: 1, mrpUnitPaise: 30000, saleUnitPaise: 27000 }] })
    useAppStore.getState().openBook(shop.bookId)
    render(<PartnersAndBooks />)
    await screen.findByRole('heading', { name: 'Test Book', level: 2 })
    section('Bills', 'Book page sections')
    fireEvent.click(await screen.findByRole('button', { name: 'Open bill A · 40' }))
    const dialog = await screen.findByRole('dialog', { name: 'Bill A · 40' })
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Open Test Book' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    section('Bills', 'Book page sections')
    fireEvent.click(await screen.findByRole('button', { name: 'Open bill A · 40' }))
    fireEvent.click(await within(await screen.findByRole('dialog', { name: 'Bill A · 40' })).findByRole('button', { name: 'Open Publisher Book' }))
    expect(await screen.findByRole('heading', { name: 'Publisher Book', level: 2 })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('an address for a partner that no longer exists says so, with a way back', async () => {
    useAppStore.getState().openPartner('gone-partner')
    render(<PartnersAndBooks />)
    expect(await screen.findByText('This partner was not found. They may have been deleted.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Open Creator One' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Back to All partners' }))
    expect(await screen.findByRole('button', { name: 'Open Creator One' })).toBeTruthy()
  })
  it('a closed fair on a book page is not marked Sold out', async () => {
    await new SalesService(repository).saveSale({ fairId: shop.fairBId, billBookCode: 'A', billNumber: '50', businessDate: '2026-12-20', paymentMode: 'cash',
      lines: [{ bookSupplyId: shop.supplyId, quantity: 4, mrpUnitPaise: 22000, saleUnitPaise: 19800 }] })
    const fairB = (await repository.getAll('Fair') as { id: string }[]).find((fair) => fair.id === shop.fairBId)!
    await repository.put({ ...fairB, status: 'closed' } as never)
    useAppStore.getState().openBook(shop.bookId)
    render(<PartnersAndBooks />)
    const table = await screen.findByRole('table', { name: 'Stock by fair' })
    const row = within(table).getByText('Fair B').closest('tr')!
    expect(row.textContent).toContain('closed')
    expect(within(row).queryByText('Sold out')).toBeNull()
  })
})
