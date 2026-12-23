// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import Bills from '../src/features/Bills'
import { repository, seedShop, type SeededShop } from './uiSeed'

let shop: SeededShop
void repository

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  sessionStorage.clear()
  useAppStore.getState().setDestination('bills')
  shop = await seedShop()
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 100))
})

describe('Bills: details over the list', () => {
  it('tapping a bill opens its details in a panel over the list; Close returns to the list', async () => {
    render(<Bills />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open bill A · 11' }))
    const panel = await screen.findByRole('dialog', { name: 'Bill A · 11' })
    expect(within(panel).getByRole('table', { name: 'Books on this bill' })).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: 'Open bill A · 11' })).toBeTruthy()
  })

  it('after visiting a book from a bill and coming back, the filters and the bill are as they were', async () => {
    render(<Bills />)
    await screen.findByRole('option', { name: 'Creator One' })
    fireEvent.change(screen.getByLabelText('Creator'), { target: { value: shop.creatorId } })
    fireEvent.click(await screen.findByRole('button', { name: 'Open bill A · 11' }))
    const panel = await screen.findByRole('dialog', { name: 'Bill A · 11' })
    fireEvent.click(within(panel).getByRole('button', { name: 'Open Test Book' }))
    expect(useAppStore.getState().bookId).toBe(shop.bookId)
    cleanup()
    // The book page's back button returns here.
    useAppStore.getState().goBack()
    expect(useAppStore.getState().destination).toBe('bills')
    render(<Bills />)
    expect(await screen.findByRole('dialog', { name: 'Bill A · 11' })).toBeTruthy()
    await waitFor(() => expect((screen.getByLabelText('Creator') as HTMLSelectElement).value).toBe(shop.creatorId), { timeout: 3000 })
  })
})

describe('Back to Finance and Inventory', () => {
  it('Finance opens again on the tab the link was on', async () => {
    const { default: Finance } = await import('../src/features/Finance')
    useAppStore.getState().setDestination('finance')
    render(<Finance onLock={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Partner shares' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Open Creator One’s page' }))
    cleanup()
    useAppStore.getState().goBack()
    render(<Finance onLock={() => {}} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Partner shares' }).getAttribute('aria-pressed')).toBe('true'))
    // From the menu it starts on Overview as usual.
    cleanup()
    useAppStore.getState().setDestination('finance')
    render(<Finance onLock={() => {}} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Overview' }).getAttribute('aria-pressed')).toBe('true'))
  })

  it('Inventory → Stock keeps its search and the open book', async () => {
    const { default: Inventory } = await import('../src/features/Inventory')
    useAppStore.getState().openInventory('stock')
    render(<Inventory />)
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'Test' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Show Test Book day by day' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Open Test Book' }))
    cleanup()
    useAppStore.getState().goBack()
    expect(useAppStore.getState().inventoryTab).toBe('stock')
    render(<Inventory />)
    expect(await screen.findByRole('button', { name: 'Open Test Book' })).toBeTruthy()
    expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('Test')
  })
})
