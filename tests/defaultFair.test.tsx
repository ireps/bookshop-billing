// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import Sales from '../src/features/Sales'
import Inventory from '../src/features/Inventory'
import Finance from '../src/features/Finance'
import { defaultFair } from '../src/domain/currentFair'
import type { EntityEnvelope } from '../src/types/domain'
import { repository, seedShop, type SeededShop } from './uiSeed'

let shop: SeededShop
type Fair = Extract<EntityEnvelope, { type: 'Fair' }>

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

async function closeFairB() {
  const fair = (await repository.getAll('Fair') as Fair[]).find((item) => item.id === shop.fairBId)!
  await repository.put({ ...fair, status: 'closed' }, fair.id)
}

const fairSelect = async (label = 'Fair') => {
  const select = await screen.findByLabelText(label) as HTMLSelectElement
  await waitFor(() => expect(select.querySelectorAll('option').length).toBeGreaterThan(1))
  return select
}

describe('The open fair is chosen for you', () => {
  it('picks the remembered fair if it is open, else the open fair that started last', () => {
    const fairs = [
      { id: 'old', status: 'active', startDate: '2026-01-01' },
      { id: 'new', status: 'active', startDate: '2026-06-01' },
      { id: 'shut', status: 'closed', startDate: '2026-12-01' },
    ] as Fair[]
    expect(defaultFair(fairs, '')).toBe('new')
    expect(defaultFair(fairs, 'old')).toBe('old')
    expect(defaultFair(fairs, 'shut')).toBe('new')
    expect(defaultFair([], 'old')).toBe('')
  })

  it('Inventory opens on the open fair', async () => {
    await closeFairB()
    render(<Inventory />)
    await waitFor(async () => expect((await fairSelect()).value).toBe(shop.fairAId))
  })

  it('Finance opens on the open fair, not All fairs', async () => {
    await closeFairB()
    render(<Finance onLock={() => undefined} />)
    await waitFor(async () => expect((await fairSelect('Active fair')).value).toBe(shop.fairAId))
  })

  it('Sales does not open on a remembered fair that has since closed', async () => {
    localStorage.setItem('onlycartoons.currentFair', shop.fairBId)
    await closeFairB()
    render(<Sales />)
    const select = await fairSelect()
    await waitFor(() => expect(select.value).toBe(shop.fairAId))
    expect([...select.querySelectorAll('option')].map((option) => option.textContent)).not.toContain('Fair B')
  })

  it('a fair picked in Sales is kept for Inventory and the next visit to Sales', async () => {
    render(<Sales />)
    fireEvent.change(await fairSelect(), { target: { value: shop.fairBId } })
    cleanup()
    render(<Inventory />)
    await waitFor(async () => expect((await fairSelect()).value).toBe(shop.fairBId))
    cleanup()
    render(<Sales />)
    await waitFor(async () => expect((await fairSelect()).value).toBe(shop.fairBId))
  })
})
