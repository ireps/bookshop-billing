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
  const parts = Number(input('Share of pack price for Test Book (%)').value) + Number(input('Share of pack price for Publisher Book (%)').value)
  expect(parts).toBe(100)
  expect(screen.getByText('Shares add up to 100%')).toBeTruthy()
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

  it('keeps parts the user typed when books are added or removed, and spreads by MRP only when asked', async () => {
    const books = new BookService(repository)
    const third = await books.createBook({ title: 'Third Book', creatorPartnerId: shop.creatorId, isbn: '', edition: '', active: true })
    await books.createSupply({ bookId: third.id, settlementPartnerId: shop.creatorId, mrpPaise: 10000, effectiveDate: '2026-01-01', active: true })
    await openTab()
    await addBook(/^Test Book/)
    await addBook(/^Publisher Book/)
    change('Share of pack price for Test Book (%)', '70')
    change('Share of pack price for Publisher Book (%)', '30')
    await addBook(/^Third Book/)
    expect(input('Share of pack price for Test Book (%)').value).toBe('70')
    expect(input('Share of pack price for Publisher Book (%)').value).toBe('30')
    expect(input('Share of pack price for Third Book (%)').value).toBe('0')
    fireEvent.click(screen.getByRole('button', { name: 'Remove Third Book' }))
    expect(input('Share of pack price for Test Book (%)').value).toBe('70')
    expect(input('Share of pack price for Publisher Book (%)').value).toBe('30')
    fireEvent.click(screen.getByRole('button', { name: 'Spread by MRP' }))
    expect(input('Share of pack price for Test Book (%)').value).toBe('42')
    expect(input('Share of pack price for Publisher Book (%)').value).toBe('58')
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
