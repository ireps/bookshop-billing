// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import Bills from '../src/features/Bills'
import Inventory from '../src/features/Inventory'
import Finance from '../src/features/Finance'
import Settings from '../src/features/Settings'
import PartnersAndBooks from '../src/features/partners/Partners'
import { repository, seedShop, type SeededShop } from './uiSeed'

let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  useAppStore.getState().setDestination('home')
  shop = await seedShop()
  localStorage.setItem('onlycartoons.currentFair', shop.fairAId)
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 100))
})

const opened = () => ({ destination: useAppStore.getState().destination, partnerId: useAppStore.getState().partnerId, bookId: useAppStore.getState().bookId })

describe('Creator and book names open their pages', () => {
  it('from a bill’s details in Bills', async () => {
    render(<Bills />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open bill A · 11' }))
    const books = await screen.findByRole('table', { name: 'Books on this bill' })
    fireEvent.click(within(books).getByRole('button', { name: 'Open Test Book' }))
    expect(opened()).toEqual({ destination: 'partners', partnerId: undefined, bookId: shop.bookId })
    // The creator also supplies it, so their name shows once, as the supplier.
    expect(within(books).getAllByRole('button', { name: 'Open Creator One’s page' })).toHaveLength(1)
    fireEvent.click(within(books).getByRole('button', { name: 'Open Creator One’s page' }))
    expect(opened()).toEqual({ destination: 'partners', partnerId: shop.creatorId, bookId: undefined })
  })

  it('from Inventory → Stock', async () => {
    useAppStore.getState().openInventory('stock')
    render(<Inventory />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show Test Book day by day' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Open Test Book' }))
    expect(opened().bookId).toBe(shop.bookId)
  })

  it('from Finance → Partner shares and Books & packs', async () => {
    render(<Finance onLock={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Partner shares' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Open Creator One’s page' }))
    expect(opened().partnerId).toBe(shop.creatorId)
    cleanup()
    render(<Finance onLock={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Books & packs' }))
    fireEvent.click((await screen.findAllByRole('button', { name: 'Open Test Book' }))[0])
    expect(opened().bookId).toBe(shop.bookId)
  })

  it('from Books & prices', async () => {
    useAppStore.getState().setDestination('partners')
    render(<PartnersAndBooks />)
    fireEvent.click(await screen.findByRole('button', { name: 'Books & prices' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Open Test Book' }))
    expect(opened().bookId).toBe(shop.bookId)
  })
})

describe('Fairs live in Settings', () => {
  it('Partners has no Fairs tab; Settings lists and creates fairs', async () => {
    useAppStore.getState().setDestination('partners')
    render(<PartnersAndBooks />)
    const tabs = await screen.findByRole('group', { name: 'Partners and books sections' })
    expect(within(tabs).queryByRole('button', { name: 'Fairs' })).toBeNull()
    cleanup()
    render(<Settings />)
    expect(await screen.findByText('Fair A')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add a fair' }))
    fireEvent.change(screen.getByLabelText('Name', { exact: true }), { target: { value: 'Winter Fair' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save fair' }))
    await waitFor(async () => expect((await repository.getAll('Fair') as { name: string }[]).some((fair) => fair.name === 'Winter Fair')).toBe(true))
  })
  it('a new fair starts from the default discount just saved in Settings', async () => {
    render(<Settings />)
    const discount = await screen.findByLabelText('Default fair discount (%)') as HTMLInputElement
    await waitFor(() => expect(discount.value).toBe('10'))
    fireEvent.change(discount, { target: { value: '15' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    await screen.findByText('Settings saved.')
    const fairs = screen.getByRole('region', { name: 'Fairs' })
    fireEvent.click(await within(fairs).findByRole('button', { name: 'Add a fair' }))
    await waitFor(() => expect((within(fairs).getByLabelText('Default discount (%)') as HTMLInputElement).value).toBe('15'))
  })
})
