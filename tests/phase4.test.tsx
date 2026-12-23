// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../src/db/database'
import { LocalRepository } from '../src/db/localRepository'
import { useAppStore } from '../src/stores/appStore'
import App from '../src/App'
import { repository, seedShop, type SeededShop } from './uiSeed'
import type { EntityEnvelope } from '../src/types/domain'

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
  vi.restoreAllMocks()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

describe('Per-type and per-fair queries', () => {
  it('reads one fair’s records of one type through an index', async () => {
    const bills = await repository.getByFair('SalesBill', shop.fairAId) as Extract<EntityEnvelope, { type: 'SalesBill' }>[]
    expect(bills.map((bill) => bill.billNumber)).toEqual(['11'])
    const movements = await repository.getByFair('InventoryMovement', shop.fairBId) as Extract<EntityEnvelope, { type: 'InventoryMovement' }>[]
    expect(movements.length).toBeGreaterThan(0)
    expect(movements.every((movement) => movement.fairId === shop.fairBId)).toBe(true)
    expect(await repository.getByFair('SalesBill', 'no-such-fair')).toEqual([])
  })

  it('indexes records by type and fair', () => {
    const indexes = db.records.schema.indexes.map((index) => index.name)
    expect(indexes).toContain('[type+payload.fairId]')
  })
})

describe('Screens load only what they need', () => {
  const screens: Array<[string, string, string]> = [
    ['Home', '#/', 'bills today'],
    ['Sales', '#/sales', 'Tap a book to add it to the bill'],
    ['Bills', '#/bills', 'Details'],
    ['Inventory', '#/inventory/receive', 'Receive books'],
    ['Partners', '#/partners', 'Tap a partner to see and change their details'],
    ['Finance', '#/finance', 'Partner shares'],
    ['Settings', '#/settings', 'Shop'],
  ]

  for (const [name, hash, ready] of screens) {
    it(`${name} never reads the whole database`, async () => {
      const getAll = vi.spyOn(LocalRepository.prototype, 'getAll')
      window.location.hash = hash
      render(<App />)
      expect((await screen.findAllByText(ready, { exact: false })).length).toBeGreaterThan(0)
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(getAll.mock.calls.length).toBeGreaterThan(0)
      expect(getAll.mock.calls.filter(([type]) => type === undefined)).toEqual([])
    })
  }

  it('editing a bill in Sales does not read the whole database', async () => {
    window.location.hash = '#/sales'
    render(<App />)
    const fairSelect = await screen.findByLabelText('Fair') as HTMLSelectElement
    await waitFor(() => expect(fairSelect.querySelectorAll('option').length).toBeGreaterThan(1))
    fireEvent.change(fairSelect, { target: { value: shop.fairAId } })
    const getAll = vi.spyOn(LocalRepository.prototype, 'getAll')
    fireEvent.click((await screen.findAllByRole('button', { name: /^Open bill / }))[0])
    fireEvent.click(await screen.findByRole('button', { name: 'Edit bill' }))
    expect(await screen.findByLabelText('Reason for correction')).toBeTruthy()
    expect(getAll.mock.calls.filter(([type]) => type === undefined)).toEqual([])
  })
})

describe('Shared repository', () => {
  it('is created once, not on every render', async () => {
    const shared = await import('../src/db/localRepository')
    expect(shared.repository).toBeInstanceOf(LocalRepository)
    expect((await import('../src/db/localRepository')).repository).toBe(shared.repository)
  })
})

describe('Sales fair picker', () => {
  it('keeps the bill number when the cashier picks the fair that is already selected', async () => {
    window.location.hash = '#/sales'
    render(<App />)
    const fairSelect = await screen.findByLabelText('Fair') as HTMLSelectElement
    const billNumber = () => (screen.getByLabelText('Bill number') as HTMLInputElement).value
    await waitFor(() => expect(billNumber()).not.toBe(''))
    const before = billNumber()
    fireEvent.change(fairSelect, { target: { value: fairSelect.value } })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(billNumber()).toBe(before)
  })
})

describe('Partner and book forms', () => {
  it('saves a new partner and a new book as active when Active is left alone', async () => {
    window.location.hash = '#/partners'
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add partner' }))
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Zed Artist' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save partner' }))
    expect(await screen.findByRole('heading', { name: 'Zed Artist', level: 2 })).toBeTruthy()
    await waitFor(async () => {
      const partners = await repository.getAll('Partner') as Extract<EntityEnvelope, { type: 'Partner' }>[]
      expect(partners.find((partner) => partner.name === 'Zed Artist')?.active).toBe(true)
    })

    fireEvent.click(screen.getByRole('button', { name: 'Back to All partners' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Books & prices', exact: true }))
    fireEvent.click(await screen.findByRole('button', { name: 'Add a book' }))
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Zed Book' } })
    const creator = screen.getByLabelText('Creator') as HTMLSelectElement
    fireEvent.change(creator, { target: { value: shop.creatorId } })
    fireEvent.click(screen.getByRole('button', { name: 'Save book' }))
    await waitFor(async () => {
      const books = await repository.getAll('Book') as Extract<EntityEnvelope, { type: 'Book' }>[]
      expect(books.find((book) => book.title === 'Zed Book')?.active).toBe(true)
    })
  })
})
