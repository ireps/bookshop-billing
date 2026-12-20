// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../src/db/database'
import { LocalRepository } from '../src/db/localRepository'
import { BookService, FairService, PartnerService } from '../src/services/masterData'
import { InventoryService, SalesService } from '../src/services/transactions'
import { todayLocal } from '../src/domain/dates'
import { useAppStore } from '../src/stores/appStore'
import App from '../src/App'
import Sales from '../src/features/Sales'
import Finance from '../src/features/Finance'

const repository = new LocalRepository()
let fairAId: string
let fairBId: string
let creatorId: string
let bookId: string
let supplyId: string

async function seed() {
  const fairs = new FairService(repository)
  fairAId = (await fairs.create({ name: 'Fair A', location: '', startDate: '2026-12-19', endDate: '2026-12-31', status: 'active', defaultDiscountBps: 1000, billBooks: ['A'] })).id
  fairBId = (await fairs.create({ name: 'Fair B', location: '', startDate: '2026-12-19', endDate: '2026-12-31', status: 'active', defaultDiscountBps: 1000, billBooks: ['A'] })).id
  const partners = new PartnerService(repository)
  creatorId = (await partners.create({ name: 'Creator One', partnerType: 'creator', contact: '', notes: '', defaultStoreShareBps: 5000, active: true })).id
  const publisherId = (await partners.create({ name: 'Publisher Co', partnerType: 'publisher', contact: '', notes: '', defaultStoreShareBps: 3000, active: true })).id
  const books = new BookService(repository)
  bookId = (await books.createBook({ title: 'Test Book', creatorPartnerId: creatorId, isbn: '', edition: '', active: true })).id
  const oldBookId = (await books.createBook({ title: 'Old Book', creatorPartnerId: creatorId, isbn: '', edition: '', active: false })).id
  const publisherBookId = (await books.createBook({ title: 'Publisher Book', creatorPartnerId: publisherId, isbn: '', edition: '', active: true })).id
  supplyId = (await books.createSupply({ bookId, settlementPartnerId: creatorId, mrpPaise: 22000, storeShareBps: 5000, effectiveDate: '2026-01-01', active: true })).id
  const oldSupplyId = (await books.createSupply({ bookId: oldBookId, settlementPartnerId: creatorId, mrpPaise: 10000, storeShareBps: 5000, effectiveDate: '2026-01-01', active: true })).id
  const publisherSupplyId = (await books.createSupply({ bookId: publisherBookId, settlementPartnerId: publisherId, mrpPaise: 30000, storeShareBps: 3000, effectiveDate: '2026-01-01', active: true })).id
  const inventory = new InventoryService(repository)
  for (const fairId of [fairAId, fairBId]) {
    await inventory.receive(fairId, '2026-12-19', [supplyId, oldSupplyId, publisherSupplyId].map((bookSupplyId) => ({ bookSupplyId, quantity: 5 })))
  }
  const line = { bookSupplyId: supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000, bookId, creatorPartnerId: creatorId, settlementPartnerId: creatorId }
  await new SalesService(repository).saveSale({ fairId: fairAId, billBookCode: 'A', billNumber: '11', businessDate: '2026-12-19', lines: [line], paymentMode: 'cash' })
  await new SalesService(repository).saveSale({ fairId: fairBId, billBookCode: 'A', billNumber: '22', businessDate: '2026-12-19', lines: [line], paymentMode: 'cash' })
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  useAppStore.setState({ destination: 'home', inventoryTab: 'receive', storageProtection: 'checking', lastBackupAt: null })
  await seed()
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
    const save = screen.getByRole('button', { name: 'Save bill' }) as HTMLButtonElement
    act(() => { save.click(); save.click() })
    expect(save.disabled).toBe(true)
    expect(await screen.findByText('Bill 12 saved.')).toBeTruthy()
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

describe('Partners supplies', () => {
  it('defaults the share to the partner default and shows save errors', async () => {
    useAppStore.setState({ destination: 'partners' })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Supplies' }))
    const form = screen.getByRole('heading', { name: 'Add stock supply' }).closest('section')!
    await waitFor(() => expect(within(form).getByLabelText('Book').querySelectorAll('option').length).toBeGreaterThan(1))
    fireEvent.change(within(form).getByLabelText('Book'), { target: { value: bookId } })
    const partnerSelect = within(form).getByLabelText('Settlement partner') as HTMLSelectElement
    const publisherOption = [...partnerSelect.options].find((option) => option.text === 'Publisher Co')!
    fireEvent.change(partnerSelect, { target: { value: publisherOption.value } })
    expect((within(form).getByLabelText('OnlyCartoons share (%)') as HTMLInputElement).value).toBe('30')

    fireEvent.change(within(form).getByLabelText('MRP in rupees per copy'), { target: { value: '100' } })
    fireEvent.change(within(form).getByLabelText('Sale price in rupees'), { target: { value: '200' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Save supply' }))
    expect(await screen.findByText('Sale price must be between zero and MRP')).toBeTruthy()
  })
})
