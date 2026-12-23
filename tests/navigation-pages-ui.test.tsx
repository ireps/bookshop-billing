// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import PartnersAndBooks from '../src/features/partners/Partners'
import Settings from '../src/features/Settings'
import { seedShop, type SeededShop } from './uiSeed'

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
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 100))
})

const sectionButton = (group: string, name: string) => within(screen.getByRole('group', { name: group })).getByRole('button', { name })
const pressed = (group: string, name: string) => sectionButton(group, name).getAttribute('aria-pressed')

async function openCreator() {
  render(<PartnersAndBooks />)
  fireEvent.click(await screen.findByRole('button', { name: 'Open Creator One' }))
  await screen.findByRole('heading', { name: 'Creator One', level: 2 })
}

describe('Partner and book pages at scale: getting around', () => {
  it('the open section is part of the address, and Back from a book returns to that section', async () => {
    await openCreator()
    fireEvent.click(sectionButton('Partner page sections', 'Books'))
    await waitFor(() => expect(window.location.hash).toBe(`#/partners/${shop.creatorId}/books`))
    fireEvent.click(await screen.findByRole('button', { name: 'Open Test Book' }))
    await screen.findByRole('heading', { name: 'Test Book', level: 2 })
    fireEvent.click(screen.getByRole('button', { name: 'Back to Creator One' }))
    await screen.findByRole('heading', { name: 'Creator One', level: 2 })
    expect(pressed('Partner page sections', 'Books')).toBe('true')
  })

  it('a book page opened from another screen goes Back to that screen', async () => {
    useAppStore.getState().setDestination('bills')
    useAppStore.getState().openBook(shop.bookId)
    render(<PartnersAndBooks />)
    await screen.findByRole('heading', { name: 'Test Book', level: 2 })
    fireEvent.click(screen.getByRole('button', { name: 'Back to Bills' }))
    expect(useAppStore.getState().destination).toBe('bills')
  })

  it('Find opens any partner or book without going back to the list; the period is kept', async () => {
    await openCreator()
    fireEvent.change(screen.getByLabelText('Period'), { target: { value: 'all' } })
    fireEvent.click(screen.getByRole('button', { name: 'Find a partner or book' }))
    const find = await screen.findByRole('dialog', { name: 'Find a partner or book' })
    fireEvent.change(within(find).getByRole('searchbox'), { target: { value: 'publ' } })
    expect(within(find).queryByRole('button', { name: /Creator One/ })).toBeNull()
    fireEvent.click(within(find).getByRole('button', { name: /^Publisher Co/ }))
    await screen.findByRole('heading', { name: 'Publisher Co', level: 2 })
    expect((screen.getByLabelText('Period') as HTMLSelectElement).value).toBe('all')
    expect(screen.getByRole('button', { name: 'Back to Creator One' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Find a partner or book' }))
    const again = await screen.findByRole('dialog', { name: 'Find a partner or book' })
    fireEvent.change(within(again).getByRole('searchbox'), { target: { value: 'test' } })
    fireEvent.click(within(again).getByRole('button', { name: /^Test Book/ }))
    await screen.findByRole('heading', { name: 'Test Book', level: 2 })
  })

  it('a book page shows one section at a time, kept in the address, and links to the creator’s other books', async () => {
    useAppStore.getState().openBook(shop.bookId)
    render(<PartnersAndBooks />)
    await screen.findByRole('heading', { name: 'Test Book', level: 2 })
    expect(screen.getByRole('table', { name: 'Stock by fair' })).toBeTruthy()
    expect(screen.queryByRole('table', { name: 'Bills with these books' })).toBeNull()
    fireEvent.click(sectionButton('Book page sections', 'Bills'))
    expect(await screen.findByRole('table', { name: 'Bills with these books' })).toBeTruthy()
    expect(screen.queryByRole('table', { name: 'Stock by fair' })).toBeNull()
    await waitFor(() => expect(window.location.hash).toBe(`#/partners/book/${shop.bookId}/bills`))
    fireEvent.click(within(screen.getByRole('group', { name: 'More by Creator One' })).getByRole('button', { name: /Old Book/ }))
    await screen.findByRole('heading', { name: 'Old Book', level: 2 })
  })
})

describe('Fewer boxes at once', () => {
  it('a partner’s details show as a summary until Edit details is tapped', async () => {
    await openCreator()
    fireEvent.click(sectionButton('Partner page sections', 'Details & prices'))
    const details = await screen.findByRole('region', { name: 'Details' })
    expect(within(details).queryByLabelText('Name')).toBeNull()
    expect(within(details).getByText('50% of MRP')).toBeTruthy()
    fireEvent.click(within(details).getByRole('button', { name: 'Edit details' }))
    expect((within(details).getByLabelText('Name') as HTMLInputElement).value).toBe('Creator One')
    fireEvent.click(within(details).getByRole('button', { name: 'Cancel' }))
    expect(within(details).queryByLabelText('Name')).toBeNull()
  })

  it('Books & prices: one line per book with its price; the add form and price editors open on a tap', async () => {
    render(<PartnersAndBooks />)
    fireEvent.click(await screen.findByRole('button', { name: 'Books & prices' }))
    const entry = (await screen.findByRole('heading', { name: 'Test Book', level: 3 })).closest('.book-entry') as HTMLElement
    expect(within(entry).getByText(/MRP ₹220\.00 · sells for ₹198\.00/)).toBeTruthy()
    expect(screen.queryByLabelText('Title')).toBeNull()
    expect(within(entry).queryByRole('button', { name: 'Edit price' })).toBeNull()
    fireEvent.click(within(entry).getByRole('button', { name: 'Prices for Test Book' }))
    expect(within(entry).getByRole('button', { name: 'Edit price' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add a book' }))
    const add = await screen.findByRole('dialog', { name: 'Add a book' })
    expect(within(add).getByLabelText('Title')).toBeTruthy()
  })

  it('Settings → Fairs: the form for a new fair opens from Add a fair', async () => {
    render(<Settings />)
    const fairs = await screen.findByRole('region', { name: 'Fairs' })
    await within(fairs).findByText('Fair A')
    expect(within(fairs).queryByLabelText('Name')).toBeNull()
    fireEvent.click(within(fairs).getByRole('button', { name: 'Add a fair' }))
    expect(within(fairs).getByLabelText('Name')).toBeTruthy()
  })
})

describe('Review fixes', () => {
  it('moving to another partner with Find starts their page afresh, with their own details', async () => {
    await openCreator()
    fireEvent.click(sectionButton('Partner page sections', 'Details & prices'))
    fireEvent.click(within(await screen.findByRole('region', { name: 'Details' })).getByRole('button', { name: 'Edit details' }))
    fireEvent.click(screen.getByRole('button', { name: 'Find a partner or book' }))
    const find = await screen.findByRole('dialog', { name: 'Find a partner or book' })
    fireEvent.click(within(find).getByRole('button', { name: /^Publisher Co/ }))
    await screen.findByRole('heading', { name: 'Publisher Co', level: 2 })
    fireEvent.click(sectionButton('Partner page sections', 'Details & prices'))
    const details = await screen.findByRole('region', { name: 'Details' })
    expect(within(details).queryByLabelText('Name')).toBeNull()
    fireEvent.click(within(details).getByRole('button', { name: 'Edit details' }))
    expect((within(details).getByLabelText('Name') as HTMLInputElement).value).toBe('Publisher Co')
  })

  it('cancelling Add a book forgets what was typed, price included', async () => {
    render(<PartnersAndBooks />)
    fireEvent.click(await screen.findByRole('button', { name: 'Books & prices' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Add a book' }))
    const add = await screen.findByRole('dialog', { name: 'Add a book' })
    fireEvent.change(within(add).getByLabelText('Title'), { target: { value: 'Draft' } })
    fireEvent.change(within(add).getByLabelText('MRP in rupees per copy'), { target: { value: '555' } })
    fireEvent.click(within(add).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add a book' }))
    const again = await screen.findByRole('dialog', { name: 'Add a book' })
    expect((within(again).getByLabelText('Title') as HTMLInputElement).value).toBe('')
    expect((within(again).getByLabelText('MRP in rupees per copy') as HTMLInputElement).value).toBe('')
  })
})
