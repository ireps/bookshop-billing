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
    ['Sales', '#/sales', 'Choose books'],
    ['Bills', '#/bills', 'Details'],
    ['Inventory', '#/inventory/receive', 'Receive books'],
    ['Partners', '#/partners', 'Create fair'],
    ['Finance', '#/finance', 'Partner balances'],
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
    const edit = await screen.findAllByRole('button', { name: 'Edit' })
    fireEvent.click(edit[0])
    expect(await screen.findByText('Selected books')).toBeTruthy()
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
