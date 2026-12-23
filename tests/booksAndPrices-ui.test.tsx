// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import { BookService } from '../src/services/masterData'
import type { EntityEnvelope } from '../src/types/domain'
import App from '../src/App'
import { repository, seedShop, type SeededShop } from './uiSeed'

const openPrices = (entry: HTMLElement) => { const toggle = within(entry).queryByRole('button', { name: /^Prices for / }); if (toggle?.getAttribute('aria-expanded') === 'false') fireEvent.click(toggle) }

type Rec<K extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: K }>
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

async function openBooks() {
  window.location.hash = '#/partners'
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Books & prices' }))
  return screen.findByRole('button', { name: 'Add a book' })
}
// The form to add a book opens over the list from Add a book.
const addForm = () => screen.queryByRole('dialog', { name: 'Add a book' }) as HTMLElement | null
  ?? (fireEvent.click(screen.getByRole('button', { name: 'Add a book' })), screen.getByRole('dialog', { name: 'Add a book' }))
const bookEntry = async (title: string) => (await screen.findByRole('heading', { name: title, level: 3 })).closest('.book-entry') as HTMLElement
const pick = async (scope: HTMLElement, label: string, text: string) => {
  const select = within(scope).getByLabelText(label) as HTMLSelectElement
  const option = await waitFor(() => { const found = [...select.options].find((item) => item.text === text); if (!found) throw new Error(`no ${text}`); return found })
  fireEvent.change(select, { target: { value: option.value } })
}
const suppliesOf = async (title: string) => {
  const book = (await repository.getAll('Book') as Rec<'Book'>[]).find((item) => item.title === title)
  return (await repository.getAll('BookSupply') as Rec<'BookSupply'>[]).filter((supply) => supply.bookId === book?.id)
}

describe('Books & prices', () => {
  it('saves a tile colour chosen for the book', async () => {
    await openBooks()
    const form = addForm()
    fireEvent.change(within(form).getByLabelText('Title'), { target: { value: 'Rose Book' } })
    await pick(form, 'Creator', 'Creator One')
    fireEvent.click(within(within(form).getByRole('radiogroup', { name: 'Tile colour' })).getByRole('radio', { name: 'Rose' }))
    fireEvent.click(within(form).getByRole('button', { name: 'Save book' }))
    expect(await screen.findByText(/Book saved/)).toBeTruthy()
    const book = (await repository.getAll('Book') as Rec<'Book'>[]).find((item) => item.title === 'Rose Book')
    expect(book?.tileColor).toBe('rose')
  })

  it('adds a book with its price in one go, supplied by its creator', async () => {
    await openBooks()
    const form = addForm()
    fireEvent.change(within(form).getByLabelText('Title'), { target: { value: 'Moon Comics' } })
    await pick(form, 'Creator', 'Creator One')
    expect((within(form).getByLabelText('Supplier (who is paid)') as HTMLSelectElement).selectedOptions[0].text).toBe('Same as creator')
    fireEvent.change(within(form).getByLabelText('MRP in rupees per copy'), { target: { value: '200' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Save book' }))
    expect(await screen.findByText('Book and price saved.')).toBeTruthy()
    const [supply] = await suppliesOf('Moon Comics')
    expect(supply.settlementPartnerId).toBe(shop.creatorId)
    expect(supply.mrpPaise).toBe(20000)
    const entry = await bookEntry('Moon Comics')
    expect(within(entry).getByText(/MRP ₹200\.00 · sells for ₹180\.00/)).toBeTruthy()
    expect(within(entry).queryByText('No price yet')).toBeNull()
  })

  it('can name a different supplier, such as a publisher', async () => {
    await openBooks()
    const form = addForm()
    fireEvent.change(within(form).getByLabelText('Title'), { target: { value: 'Moon Comics' } })
    await pick(form, 'Creator', 'Creator One')
    await pick(form, 'Supplier (who is paid)', 'Publisher Co')
    fireEvent.change(within(form).getByLabelText('MRP in rupees per copy'), { target: { value: '200' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Save book' }))
    await screen.findByText('Book and price saved.')
    expect((await suppliesOf('Moon Comics'))[0].settlementPartnerId).toBe(shop.publisherSupplyId ? (await repository.getAll('BookSupply') as Rec<'BookSupply'>[]).find((item) => item.id === shop.publisherSupplyId)!.settlementPartnerId : '')
  })

  it('saves a book without a price, marks it, and filters to books without a price', async () => {
    await openBooks()
    const form = addForm()
    fireEvent.change(within(form).getByLabelText('Title'), { target: { value: 'Moon Comics' } })
    await pick(form, 'Creator', 'Creator One')
    fireEvent.click(within(form).getByRole('button', { name: 'Save book' }))
    expect(await screen.findByText('Book saved. It has no price yet, so it can’t be sold.')).toBeTruthy()
    expect(within(await bookEntry('Moon Comics')).getByText('No price yet')).toBeTruthy()
    expect(screen.getByText('4 books · 1 without a price')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Without a price (1)' }))
    expect(await bookEntry('Moon Comics')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Test Book', level: 3 })).toBeNull()
  })

  it('adds a price from the book’s own entry with the creator already chosen', async () => {
    await new BookService(repository).createBook({ title: 'Moon Comics', creatorPartnerId: shop.creatorId, isbn: '', edition: '', active: true })
    await openBooks()
    const entry = await bookEntry('Moon Comics')
    fireEvent.click(within(entry).getByRole('button', { name: 'Add price for Moon Comics' }))
    expect((within(entry).getByLabelText('Supplier (who is paid)') as HTMLSelectElement).selectedOptions[0].text).toBe('Creator One')
    fireEvent.change(within(entry).getByLabelText('MRP in rupees per copy'), { target: { value: '150' } })
    fireEvent.click(within(entry).getByRole('button', { name: 'Save price' }))
    expect(await screen.findByText('Price saved.')).toBeTruthy()
    await waitFor(async () => expect((await suppliesOf('Moon Comics'))[0]?.mrpPaise).toBe(15000))
    expect(within(await bookEntry('Moon Comics')).queryByText('No price yet')).toBeNull()
  })

  it('does not save the book when its price is wrong', async () => {
    await openBooks()
    const form = addForm()
    fireEvent.change(within(form).getByLabelText('Title'), { target: { value: 'Moon Comics' } })
    await pick(form, 'Creator', 'Creator One')
    fireEvent.change(within(form).getByLabelText('MRP in rupees per copy'), { target: { value: '100' } })
    fireEvent.change(within(form).getByLabelText('Sale price in rupees'), { target: { value: '200' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Save book' }))
    expect(await within(form).findByText('Sale price must be between zero and MRP')).toBeTruthy()
    expect((await repository.getAll('Book') as Rec<'Book'>[]).some((book) => book.title === 'Moon Comics')).toBe(false)
  })

  it('lists every dated price of a line under its book', async () => {
    await new BookService(repository).createSupply({ bookId: shop.bookId, settlementPartnerId: shop.creatorId, mrpPaise: 25000, effectiveDate: '2027-01-01', active: true })
    await openBooks()
    const entry = await bookEntry('Test Book')
    openPrices(entry)
    expect(within(entry).getByText('From 2026-01-01: MRP ₹220.00 · Sale ₹198.00')).toBeTruthy()
    expect(within(entry).getByText('From 2027-01-01: MRP ₹250.00 · Sale ₹225.00')).toBeTruthy()
  })

  it('offers to merge two lines for the same book and supplier', async () => {
    const duplicate: Rec<'BookSupply'> = {
      type: 'BookSupply', id: 'dup', bookId: shop.bookId, settlementPartnerId: shop.creatorId, mrpPaise: 24000, salePricePaise: 21600,
      priceHistory: [{ effectiveDate: '2026-12-01', mrpPaise: 24000, salePricePaise: 21600 }], effectiveDate: '2026-12-01', active: true, updatedAt: '',
    }
    await repository.put(duplicate, duplicate.id)
    await openBooks()
    openPrices(await bookEntry('Test Book'))
    const merge = await screen.findAllByRole('button', { name: 'Merge the other Test Book · Creator One line into this one' })
    fireEvent.click(merge[0])
    expect(await screen.findByText('Price lines merged.')).toBeTruthy()
    await waitFor(async () => expect(await suppliesOf('Test Book')).toHaveLength(1))
  })

  it('opens a price for editing from the partner page', async () => {
    window.location.hash = '#/partners'
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open Creator One' }))
    fireEvent.click(within(await screen.findByRole('group', { name: 'Partner page sections' })).getByRole('button', { name: 'Details & prices' }))
    const books = await screen.findByRole('region', { name: 'Books and prices' })
    const entry = (await within(books).findByRole('heading', { name: 'Test Book', level: 3 })).closest('.book-entry') as HTMLElement
    openPrices(entry); fireEvent.click(within(entry).getByRole('button', { name: 'Edit price' }))
    expect((await within(entry).findByLabelText('MRP (₹)') as HTMLInputElement).value).toBe('220.00')
  })

  it('can move a price line to another book', async () => {
    await new BookService(repository).createBook({ title: 'Moon Comics', creatorPartnerId: shop.creatorId, isbn: '', edition: '', active: true })
    await openBooks()
    const entry = await bookEntry('Test Book')
    openPrices(entry); fireEvent.click(within(entry).getByRole('button', { name: 'Edit price' }))
    await pick(entry, 'Book', 'Moon Comics')
    fireEvent.change(within(entry).getByLabelText('Reason for correction'), { target: { value: 'Entered on the wrong book' } })
    fireEvent.click(within(entry).getByRole('button', { name: 'Save price' }))
    expect(await screen.findByText('Price line updated.')).toBeTruthy()
    await waitFor(async () => expect((await suppliesOf('Moon Comics')).map((supply) => supply.id)).toEqual([shop.supplyId]))
  })

  it('closes the editor of a line that is merged away', async () => {
    const duplicate: Rec<'BookSupply'> = {
      type: 'BookSupply', id: 'dup', bookId: shop.bookId, settlementPartnerId: shop.creatorId, mrpPaise: 24000, salePricePaise: 21600,
      priceHistory: [{ effectiveDate: '2026-12-01', mrpPaise: 24000, salePricePaise: 21600 }], effectiveDate: '2026-12-01', active: true, updatedAt: '',
    }
    await repository.put(duplicate, duplicate.id)
    await openBooks()
    const entry = await bookEntry('Test Book')
    openPrices(entry)
    const lines = within(entry).getAllByRole('button', { name: 'Edit price' })
    fireEvent.click(lines[1])
    expect(within(entry).getByLabelText('Reason for correction')).toBeTruthy()
    fireEvent.click(within(entry).getAllByRole('button', { name: 'Merge the other Test Book · Creator One line into this one' })[0])
    await screen.findByText('Price lines merged.')
    await waitFor(() => expect(within(entry).queryByLabelText('Reason for correction')).toBeNull())
  })

  it('finds a book by the first letter of its supplier', async () => {
    await openBooks()
    await bookEntry('Test Book')
    fireEvent.click(screen.getByRole('button', { name: 'C' }))
    expect(await bookEntry('Test Book')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Publisher Book', level: 3 })).toBeNull()
  })

  it('clears the form when the book is saved but its price is not, so it is not added twice', async () => {
    const service = BookService.prototype as unknown as { createSupply: (...args: unknown[]) => Promise<unknown> }
    const original = service.createSupply
    service.createSupply = () => Promise.reject(new Error('Disk full'))
    try {
      await openBooks()
      const form = addForm()
      fireEvent.change(within(form).getByLabelText('Title'), { target: { value: 'Moon Comics' } })
      await pick(form, 'Creator', 'Creator One')
      fireEvent.change(within(form).getByLabelText('MRP in rupees per copy'), { target: { value: '200' } })
      fireEvent.click(within(form).getByRole('button', { name: 'Save book' }))
      expect(await screen.findByText('Moon Comics was saved, but its price was not: Disk full. Add the price from the book’s entry below.')).toBeTruthy()
      // The form closes; opened again, it is empty.
      expect(screen.queryByRole('dialog', { name: 'Add a book' })).toBeNull()
      expect((within(addForm()).getByLabelText('Title') as HTMLInputElement).value).toBe('')
    } finally { service.createSupply = original }
  })
})

