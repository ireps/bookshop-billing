// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../src/db/database'
import { repository, seedShop } from './uiSeed'
import { todayLocal } from '../src/domain/dates'
import { useAppStore } from '../src/stores/appStore'
import App from '../src/App'
import Sales from '../src/features/Sales'
import Finance from '../src/features/Finance'

let fairAId: string
let bookId: string

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  window.location.hash = ''
  useAppStore.setState({ destination: 'home', inventoryTab: 'receive', storageProtection: 'checking', lastBackupAt: null })
  ;({ fairAId, bookId } = await seedShop())
})

afterEach(async () => {
  cleanup()
  vi.unstubAllGlobals()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

describe('Home', () => {
  it('shows storage protection and the last backup date, and opens Stock count', async () => {
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persisted: async () => false, persist: async () => true } })
    localStorage.setItem('onlycartoons.lastBackupAt', '2026-12-20T10:00:00.000Z')
    render(<App />)
    expect(await screen.findByText(/Storage is protected/)).toBeTruthy()
    expect(screen.getByText(/Last backup: 2026-12-20/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Add stock count/ }))
    expect(await screen.findByRole('heading', { name: 'Post a physical count' })).toBeTruthy()
  })

  it('warns when storage is not protected and there is no backup', async () => {
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persisted: async () => false, persist: async () => false } })
    render(<App />)
    expect(await screen.findByText(/Storage is not protected/)).toBeTruthy()
    expect(screen.getByText(/No backup yet/)).toBeTruthy()
  })
})

describe('Sales', () => {
  async function renderForFairA() {
    render(<Sales />)
    const fairSelect = await screen.findByLabelText('Fair') as HTMLSelectElement
    await waitFor(() => expect(fairSelect.querySelectorAll('option').length).toBeGreaterThan(1))
    fireEvent.change(fairSelect, { target: { value: fairAId } })
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
  }

  it('lists only the selected fair\'s recent bills', async () => {
    await renderForFairA()
    expect(screen.getByText('A · 11')).toBeTruthy()
    expect(screen.queryByText('A · 22')).toBeNull()
  })

  it('shows books whose creator is a publisher and hides inactive books', async () => {
    await renderForFairA()
    fireEvent.click(await screen.findByRole('button', { name: /Publisher Co/ }))
    expect(await screen.findByRole('button', { name: /Publisher Book/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Creator One/ }))
    expect(await screen.findByRole('button', { name: /Test Book/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Old Book/ })).toBeNull()
  })

  it('disables Save while saving so a double tap records one bill', async () => {
    await renderForFairA()
    fireEvent.click(await screen.findByRole('button', { name: /Creator One/ }))
    fireEvent.click(await screen.findByRole('button', { name: /Test Book/ }))
    fireEvent.click(screen.getByRole('button', { name: /View cart/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue to checkout' }))
    const save = screen.getByRole('button', { name: 'Save & next bill' }) as HTMLButtonElement
    act(() => { save.click(); save.click() })
    expect(save.disabled).toBe(true)
    expect(await screen.findByText(/Bill 12 saved/)).toBeTruthy()
    expect(screen.queryByText(/already recorded/)).toBeNull()
    const bills = (await repository.getAll('SalesBill')).filter((bill) => bill.type === 'SalesBill' && bill.fairId === fairAId)
    expect(bills).toHaveLength(2)
  })
})

describe('Finance', () => {
  it('keeps the settlement, cash check and fair close dates separate', async () => {
    render(<Finance onLock={() => undefined} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Settlements' }))
    fireEvent.change(screen.getByLabelText('Settlement date'), { target: { value: '2026-12-01' } })
    expect((screen.getByLabelText('Cash check date') as HTMLInputElement).value).toBe(todayLocal())
    fireEvent.change(screen.getByLabelText('Cash check date'), { target: { value: '2026-12-02' } })
    expect((screen.getByLabelText('Settlement date') as HTMLInputElement).value).toBe('2026-12-01')
    fireEvent.click(screen.getByRole('button', { name: 'Fair close' }))
    expect((screen.getByLabelText('Closing date') as HTMLInputElement).value).toBe(todayLocal())
  })
})

describe('Finance lists after the UI rework', () => {
  it('filters settlements by partner and daily closings by fair separately, and names fair-close inputs by book', async () => {
    render(<Finance onLock={() => undefined} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Settlements' }))
    expect(screen.getByRole('group', { name: 'Partner first letter' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Fair first letter' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Fair close' }))
    expect(screen.getByRole('group', { name: 'Fair first letter' })).toBeTruthy()
    expect(await screen.findByLabelText('Returned: Test Book')).toBeTruthy()
  })
})

describe('Partners prices', () => {
  it('shows the supplier\'s OnlyCartoons share instead of asking for one, and shows save errors', async () => {
    window.location.hash = '#/partners'
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Prices' }))
    const form = screen.getByRole('heading', { name: 'Add a price' }).closest('section')!
    await waitFor(() => expect(within(form).getByLabelText('Book').querySelectorAll('option').length).toBeGreaterThan(1))
    fireEvent.change(within(form).getByLabelText('Book'), { target: { value: bookId } })
    const partnerSelect = within(form).getByLabelText('Supplier') as HTMLSelectElement
    const publisherOption = [...partnerSelect.options].find((option) => option.text === 'Publisher Co')!
    fireEvent.change(partnerSelect, { target: { value: publisherOption.value } })
    expect(within(form).queryByLabelText('OnlyCartoons share (%)')).toBeNull()
    expect(within(form).getByText('OnlyCartoons share: 30%, set on Publisher Co in Partners.')).toBeTruthy()

    fireEvent.change(within(form).getByLabelText('MRP in rupees per copy'), { target: { value: '100' } })
    fireEvent.change(within(form).getByLabelText('Sale price in rupees'), { target: { value: '200' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Save price' }))
    expect(await screen.findByText('Sale price must be between zero and MRP')).toBeTruthy()
  })
})
