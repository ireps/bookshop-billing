// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import { ComboPackService } from '../src/services/comboPacks'
import { DeletionService } from '../src/services/deletion'
import { BookService } from '../src/services/masterData'
import App from '../src/App'
import { SalesService } from '../src/services/transactions'
import { repository, seedShop, type SeededShop } from './uiSeed'

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  window.location.hash = ''
  useAppStore.setState({ destination: 'home', inventoryTab: 'receive', storageProtection: 'checking', lastBackupAt: null })
  shop = await seedShop()
})
let shop: SeededShop

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

const input = (label: string) => screen.getByLabelText(label) as HTMLInputElement
const change = (label: string, value: string) => fireEvent.change(input(label), { target: { value } })

async function openTab() {
  window.location.hash = '#/partners'
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Combo packs' }))
  await screen.findByText('Add a combo pack')
}

async function addBook(text: RegExp) {
  const select = screen.getByLabelText('Add book') as HTMLSelectElement
  const option = await waitFor(() => {
    const found = Array.from(select.options).find((item) => text.test(item.text))
    if (!found) throw new Error('option missing')
    return found
  })
  fireEvent.change(select, { target: { value: option.value } })
}

async function createPack() {
  await openTab()
  await addBook(/^Test Book/)
  await addBook(/^Publisher Book/)
  expect(input('OnlyCartoons share for Test Book (%)').value).toBe('50')
  expect(input('OnlyCartoons share for Publisher Book (%)').value).toBe('30')
  // A book comes in at its sale price, and the pack price is the books' prices added up.
  expect(input('Price of Test Book in the pack (₹)').value).toBe('198.00')
  expect(input('Price of Publisher Book in the pack (₹)').value).toBe('270.00')
  expect(input('Pack price in rupees').value).toBe('468.00')
  change('Pack name', 'Duo')
  change('Pack price in rupees', '400')
  fireEvent.click(screen.getByRole('button', { name: 'Save pack' }))
  expect(await screen.findByText('Combo pack saved.')).toBeTruthy()
}

describe('Combo packs tab', () => {
  it('adds a pack with default shares', async () => {
    await createPack()
    expect(await screen.findByRole('button', { name: 'Edit Duo' })).toBeTruthy()
    const [pack] = await new ComboPackService(repository).list()
    expect(pack.name).toBe('Duo')
    expect(pack.pricePaise).toBe(40000)
    expect(pack.items.map((item) => item.storeShareBps).sort()).toEqual([3000, 5000])
    expect(pack.items.reduce((sum, item) => sum + item.packShareBps, 0)).toBe(10000)
  })

  it('edits a pack with a reason', async () => {
    await createPack()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Duo' }))
    await screen.findByText('Edit combo pack')
    change('Pack price in rupees', '380')
    const save = screen.getByRole('button', { name: 'Save pack' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    change('Reason for change', 'Festival offer')
    expect(save.disabled).toBe(false)
    fireEvent.click(save)
    await waitFor(async () => expect((await new ComboPackService(repository).list())[0].pricePaise).toBe(38000))
  })

  it('offers Mark inactive instead for a pack that has been sold', async () => {
    const pack = await new ComboPackService(repository).create({ name: 'Sold duo', pricePaise: 40000, active: true, items: [
      { bookSupplyId: shop.supplyId, packShareBps: 5000, storeShareBps: 4000 },
      { bookSupplyId: shop.publisherSupplyId, packShareBps: 5000, storeShareBps: 2000 },
    ] })
    await new SalesService(repository).saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '95', businessDate: '2026-12-20', lines: [], packs: [{ comboPackId: pack.id, quantity: 1 }], paymentMode: 'cash' })
    await openTab()
    fireEvent.click(await screen.findByRole('button', { name: 'More actions for Sold duo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete Sold duo' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Mark inactive instead' }))
    await waitFor(async () => expect((await new ComboPackService(repository).list())[0].active).toBe(false))
  })

  it('warns on a pack that has an inactive book', async () => {
    await new ComboPackService(repository).create({ name: 'Warn duo', pricePaise: 40000, active: true, items: [
      { bookSupplyId: shop.supplyId, packShareBps: 5000, storeShareBps: 4000 },
      { bookSupplyId: shop.publisherSupplyId, packShareBps: 5000, storeShareBps: 2000 },
    ] })
    await new DeletionService(repository).deactivate('BookSupply', shop.publisherSupplyId)
    await openTab()
    expect(await screen.findByText(/Warn duo has an inactive book: Publisher Book/)).toBeTruthy()
  })

  it('sets each book’s price in the pack, and the pack price follows', async () => {
    await openTab()
    await addBook(/^Test Book/)
    await addBook(/^Publisher Book/)
    change('Price of Test Book in the pack (₹)', '150')
    change('Price of Publisher Book in the pack (₹)', '250')
    expect(input('Pack price in rupees').value).toBe('400.00')
    change('Pack name', 'Priced')
    fireEvent.click(screen.getByRole('button', { name: 'Save pack' }))
    expect(await screen.findByText('Combo pack saved.')).toBeTruthy()
    const [pack] = await new ComboPackService(repository).list()
    expect(pack.pricePaise).toBe(40000)
    expect(pack.items.map((item) => item.pricePaise)).toEqual([15000, 25000])
  })

  it('a new pack price is spread over the books by their prices; Spread by MRP spreads it by MRP', async () => {
    await openTab()
    await addBook(/^Test Book/)
    await addBook(/^Publisher Book/)
    change('Price of Test Book in the pack (₹)', '100')
    change('Price of Publisher Book in the pack (₹)', '300')
    change('Pack price in rupees', '200')
    expect(input('Price of Test Book in the pack (₹)').value).toBe('50.00')
    expect(input('Price of Publisher Book in the pack (₹)').value).toBe('150.00')
    fireEvent.click(screen.getByRole('button', { name: 'Spread by MRP' }))
    // MRPs ₹220 and ₹300.
    expect(input('Price of Test Book in the pack (₹)').value).toBe('84.62')
    expect(input('Price of Publisher Book in the pack (₹)').value).toBe('115.38')
    expect(input('Pack price in rupees').value).toBe('200.00')
  })

  it('keeps typed prices when a book is added or removed', async () => {
    const books = new BookService(repository)
    const third = await books.createBook({ title: 'Third Book', creatorPartnerId: shop.creatorId, isbn: '', edition: '', active: true })
    await books.createSupply({ bookId: third.id, settlementPartnerId: shop.creatorId, mrpPaise: 10000, effectiveDate: '2026-01-01', active: true })
    await openTab()
    await addBook(/^Test Book/)
    await addBook(/^Publisher Book/)
    change('Price of Test Book in the pack (₹)', '150')
    await addBook(/^Third Book/)
    expect(input('Price of Test Book in the pack (₹)').value).toBe('150')
    // Third Book: MRP ₹100, sale price ₹90.
    expect(input('Price of Third Book in the pack (₹)').value).toBe('90.00')
    expect(input('Pack price in rupees').value).toBe('510.00')
    fireEvent.click(screen.getByRole('button', { name: 'Remove Third Book' }))
    expect(input('Pack price in rupees').value).toBe('420.00')
  })

  it('shows book prices for a pack saved with shares only', async () => {
    await new ComboPackService(repository).create({ name: 'Old duo', pricePaise: 40000, active: true, items: [
      { bookSupplyId: shop.supplyId, packShareBps: 2500, storeShareBps: 4000 },
      { bookSupplyId: shop.publisherSupplyId, packShareBps: 7500, storeShareBps: 2000 },
    ] })
    await openTab()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Old duo' }))
    expect(input('Price of Test Book in the pack (₹)').value).toBe('100.00')
    expect(input('Price of Publisher Book in the pack (₹)').value).toBe('300.00')
    expect(input('Pack price in rupees').value).toBe('400.00')
  })

  it('adds another pack’s books, with their prices and shares, to a new pack', async () => {
    const books = new BookService(repository)
    const third = await books.createBook({ title: 'Third Book', creatorPartnerId: shop.creatorId, isbn: '', edition: '', active: true })
    await books.createSupply({ bookId: third.id, settlementPartnerId: shop.creatorId, mrpPaise: 10000, effectiveDate: '2026-01-01', active: true })
    await new ComboPackService(repository).create({ name: 'Duo', pricePaise: 40000, active: true, items: [
      { bookSupplyId: shop.supplyId, packShareBps: 0, storeShareBps: 4000, pricePaise: 15000 },
      { bookSupplyId: shop.publisherSupplyId, packShareBps: 0, storeShareBps: 2000, pricePaise: 25000 },
    ] })
    await openTab()
    await addBook(/^Third Book/)
    const select = await screen.findByLabelText('Add combo pack') as HTMLSelectElement
    const option = Array.from(select.options).find((item) => item.text.startsWith('Duo'))!
    fireEvent.change(select, { target: { value: option.value } })
    expect(input('Price of Test Book in the pack (₹)').value).toBe('150.00')
    expect(input('Price of Publisher Book in the pack (₹)').value).toBe('250.00')
    expect(input('OnlyCartoons share for Test Book (%)').value).toBe('40')
    expect(input('OnlyCartoons share for Publisher Book (%)').value).toBe('20')
    expect(input('Pack price in rupees').value).toBe('490.00')
    // A pack whose books are all in already adds nothing, and says so.
    fireEvent.change(select, { target: { value: option.value } })
    expect(screen.getByText(/Test Book, Publisher Book (are )?already in this pack/)).toBeTruthy()
    change('Pack name', 'Trio')
    fireEvent.click(screen.getByRole('button', { name: 'Save pack' }))
    expect(await screen.findByText('Combo pack saved.')).toBeTruthy()
    const trio = (await new ComboPackService(repository).list()).find((pack) => pack.name === 'Trio')!
    expect(trio.pricePaise).toBe(49000)
    expect(trio.items).toHaveLength(3)
  })
})

describe('Add book list when price lines are inactive', () => {
  it('shows inactive lines greyed out and says how to make them available', async () => {
    const supplies = await repository.getAll('BookSupply') as import('../src/types/domain').EntityEnvelope[]
    for (const supply of supplies) await repository.put({ ...supply, active: false } as never, (supply as { id: string }).id)
    await openTab()
    const select = screen.getByLabelText('Add book') as HTMLSelectElement
    const option = await waitFor(() => {
      const found = Array.from(select.options).find((item) => item.text.startsWith('Test Book'))
      if (!found) throw new Error('option missing')
      return found
    })
    expect(option.disabled).toBe(true)
    expect(option.text).toContain('inactive')
    expect(screen.getByText(/All price lines are inactive/)).toBeTruthy()
  })

  it('says to add a price when there are no price lines at all', async () => {
    for (const supply of await repository.getAll('BookSupply') as { id: string }[]) await repository.delete(supply.id)
    await openTab()
    expect(await screen.findByText(/No price lines yet/)).toBeTruthy()
  })
})

describe('Combo pack form (review fixes)', () => {
  it('typing a pack price keyboard-stroke by stroke keeps every book’s part', async () => {
    await openTab()
    await addBook(/^Test Book/)
    await addBook(/^Publisher Book/)
    change('Price of Test Book in the pack (₹)', '100')
    change('Price of Publisher Book in the pack (₹)', '0.01')
    for (const text of ['1', '15', '150']) change('Pack price in rupees', text)
    expect(Number(input('Price of Publisher Book in the pack (₹)').value)).toBeGreaterThan(0)
    expect(input('Price of Test Book in the pack (₹)').value).toBe('149.99')
  })

  it('Spread by MRP spreads the pack price that was typed', async () => {
    await openTab()
    await addBook(/^Test Book/)
    await addBook(/^Publisher Book/)
    change('Pack price in rupees', '260')
    fireEvent.click(screen.getByRole('button', { name: 'Spread by MRP' }))
    expect(input('Price of Test Book in the pack (₹)').value).toBe('110.00')
    expect(input('Price of Publisher Book in the pack (₹)').value).toBe('150.00')
  })

  it('a pack price that can’t be spread goes back to the books’ total when you leave the box', async () => {
    await openTab()
    change('Pack price in rupees', '300')
    fireEvent.blur(input('Pack price in rupees'))
    expect(input('Pack price in rupees').value).toBe('')
  })
})
