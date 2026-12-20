// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import App from '../src/App'
import { repository, seedShop, type SeededShop } from './uiSeed'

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

describe('Delete in the screens', () => {
  it('deletes a bill from the Bills screen after showing what goes with it', async () => {
    window.location.hash = '#/bills'
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Details for bill A · 11' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete bill A · 11' }))
    const dialog = await screen.findByRole('dialog', { name: /^Delete Bill A · 11/ })
    expect(within(dialog).getByText('This cannot be undone.')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete for good' }))
    expect(await screen.findByText(/Bill A · 11 .* was deleted\./)).toBeTruthy()
    await waitFor(async () => expect((await repository.getAll('SalesBill')).some((bill) => bill.type === 'SalesBill' && bill.fairId === shop.fairAId)).toBe(false))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Details for bill A · 11' })).toBeNull())
  })

  it('offers Inactive for a partner that is in use', async () => {
    window.location.hash = '#/partners'
    render(<App />)
    // The Partners screen loads on demand: wait for its own Partners tab next to the navigation button.
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Partners', exact: true })).toHaveLength(2))
    fireEvent.click(screen.getAllByRole('button', { name: 'Partners', exact: true }).at(-1)!)
    fireEvent.click(await screen.findByRole('button', { name: 'More actions for Creator One' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Creator One' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete Partner Creator One' })
    expect(within(dialog).getByText(/Creator One is used by/)).toBeTruthy()
    expect(within(dialog).queryByRole('button', { name: 'Delete for good' })).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark inactive instead' }))
    expect(await screen.findByText('Partner Creator One is now inactive.')).toBeTruthy()
    await waitFor(async () => {
      const partner = (await repository.getAll('Partner')).find((item) => item.id === shop.creatorId)
      expect(partner?.type === 'Partner' && partner.active).toBe(false)
    })
  })
})
