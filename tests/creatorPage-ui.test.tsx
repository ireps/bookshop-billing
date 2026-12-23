// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import PartnersAndBooks from '../src/features/partners/Partners'
import { SettingsService } from '../src/services/settings'
import { SettlementService } from '../src/services/finance'
import { repository, seedShop, type SeededShop } from './uiSeed'

let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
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

const section = (name: string) => fireEvent.click(within(screen.getByRole('group', { name: 'Partner page sections' })).getByRole('button', { name }))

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
})
