// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import { SalesService } from '../src/services/transactions'
import Sales from '../src/features/Sales'
import Home from '../src/features/Home'
import type { EntityEnvelope, ParkedDraft } from '../src/types/domain'
import { repository, seedShop, type SeededShop } from './uiSeed'

type Rec<K extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: K }>
const sales = new SalesService(repository)
let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  window.location.hash = ''
  useAppStore.setState({ destination: 'sales', inventoryTab: 'receive', storageProtection: 'checking', lastBackupAt: null })
  shop = await seedShop()
  localStorage.setItem('onlycartoons.currentFair', shop.fairAId)
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

const emptyDraft: ParkedDraft = { lines: [], packs: [], combo: '', customComboAllocation: false, paymentMode: 'cash', cash: '', online: '', onlineReference: '', cashReceived: '' }
const parked = () => repository.getAll('ParkedBill') as Promise<Rec<'ParkedBill'>[]>
const bills = () => repository.getAll('SalesBill') as Promise<Rec<'SalesBill'>[]>
const line = () => ({ bookSupplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000, bookId: shop.bookId, creatorPartnerId: shop.creatorId, settlementPartnerId: shop.creatorId })

describe('Parking a bill (service)', () => {
  it('keeps the number: the next bill skips it, and no stock or money moves', async () => {
    expect(await sales.nextBillNumber(shop.fairAId, 'A')).toBe(12)
    const draft = { ...emptyDraft, lines: [{ supplyId: shop.supplyId, quantity: 2, mrpUnitPaise: 22000, saleUnitPaise: 19800, bundleShareBps: 0 }] }
    const saved = await sales.parkBill({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', note: 'Customer fetching wallet', draft })
    expect(saved.billNumber).toBe('12')
    expect(await sales.nextBillNumber(shop.fairAId, 'A')).toBe(13)
    const movements = (await repository.getAll('InventoryMovement')) as Rec<'InventoryMovement'>[]
    expect(movements.some((item) => item.sourceId === saved.id)).toBe(false)
    expect((await bills()).length).toBe(2)
    expect((await parked())[0]).toMatchObject({ note: 'Customer fetching wallet', draft })
  })

  it('a parked number can’t be used by another bill, or parked twice', async () => {
    await sales.parkBill({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', note: '', draft: emptyDraft })
    await expect(sales.saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', lines: [line()], paymentMode: 'cash' }))
      .rejects.toThrow(/parked/)
    await expect(sales.parkBill({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', note: '', draft: emptyDraft }))
      .rejects.toThrow(/parked/)
    await expect(sales.parkBill({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '11', businessDate: '2026-12-20', note: '', draft: emptyDraft }))
      .rejects.toThrow(/already/)
  })

  it('saving the parked bill posts it under its number and removes it from the parked list', async () => {
    const saved = await sales.parkBill({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', note: '', draft: emptyDraft })
    await sales.saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', lines: [line()], paymentMode: 'cash', parkedBillId: saved.id })
    expect(await parked()).toEqual([])
    expect((await bills()).some((bill) => bill.billNumber === '12' && bill.status === 'posted')).toBe(true)
  })

  it('parking again updates the same parked bill', async () => {
    const saved = await sales.parkBill({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', note: 'one', draft: emptyDraft })
    await sales.parkBill({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', note: 'two', draft: emptyDraft, parkedBillId: saved.id })
    const all = await parked()
    expect(all.length).toBe(1)
    expect(all[0].note).toBe('two')
  })

  it('discarding a parked bill leaves its number unused (a gap) and records why', async () => {
    const saved = await sales.parkBill({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', note: '', draft: emptyDraft })
    await sales.discardParked(saved.id, 'Customer didn’t come back')
    expect(await parked()).toEqual([])
    expect(await sales.nextBillNumber(shop.fairAId, 'A')).toBe(13)
    const audits = (await repository.getAll('AuditLog')) as Rec<'AuditLog'>[]
    expect(audits.find((item) => item.operation === 'parked-discarded')?.reason).toBe('Customer didn’t come back')
  })

  it('can’t park on a closed fair', async () => {
    const fair = ((await repository.getAll('Fair')) as Rec<'Fair'>[]).find((item) => item.id === shop.fairBId)!
    await repository.put({ ...fair, status: 'closed' })
    await expect(sales.parkBill({ fairId: shop.fairBId, billBookCode: 'A', billNumber: '23', businessDate: '2026-12-20', note: '', draft: emptyDraft }))
      .rejects.toThrow(/closed/)
  })
})

async function openTill(number = '12') {
  render(<Sales />)
  await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe(number))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add Test Book to the bill' }).hasAttribute('disabled')).toBe(false))
}

describe('Parking a bill (till)', () => {
  it('Park keeps the bill’s number and books, starts the next bill, and Resume brings it back to save', async () => {
    await openTill()
    fireEvent.click(screen.getByRole('button', { name: /Add Test Book to the bill/ }))
    const bill = screen.getByRole('region', { name: 'Bill' })
    await within(bill).findByText('Bill A · 12')
    fireEvent.click(within(bill).getByRole('button', { name: 'Park bill' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/What’s missing/), { target: { value: 'Need customer phone' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Park bill' }))

    await within(bill).findByText('Bill A · 13')
    const list = (await screen.findByRole('heading', { name: 'Parked bills' })).closest('[data-slot="card"]') as HTMLElement
    expect(within(list).getByText('A · 12')).toBeTruthy()
    expect(within(list).getByText(/Need customer phone/)).toBeTruthy()

    fireEvent.click(within(list).getByRole('button', { name: 'Resume bill A · 12' }))
    await within(bill).findByText('Bill A · 12')
    expect(within(bill).getByText('Parked')).toBeTruthy()
    expect(within(bill).getByLabelText('Price of Test Book (₹ each)')).toBeTruthy()
    fireEvent.click(within(bill).getByRole('button', { name: /Save bill/ }))
    await waitFor(async () => expect((await bills()).some((item) => item.billNumber === '12')).toBe(true))
    expect(await parked()).toEqual([])
    await within(bill).findByText('Bill A · 13')
  })

  it('an empty bill can be parked just to keep its number', async () => {
    await openTill()
    const bill = screen.getByRole('region', { name: 'Bill' })
    await within(bill).findByText('Bill A · 12')
    fireEvent.click(within(bill).getByRole('button', { name: 'Park bill' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Park bill' }))
    await within(bill).findByText('Bill A · 13')
    expect((await parked())[0].billNumber).toBe('12')
  })

  it('Resume is blocked while another bill has books in it', async () => {
    await sales.parkBill({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', note: '', draft: emptyDraft })
    await openTill('13')
    fireEvent.click(screen.getByRole('button', { name: /Add Test Book to the bill/ }))
    expect((await screen.findByRole('button', { name: 'Resume bill A · 12' })).hasAttribute('disabled')).toBe(true)
  })

  it('Discard asks why and removes the parked bill', async () => {
    await sales.parkBill({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', note: '', draft: emptyDraft })
    await openTill('13')
    fireEvent.click(await screen.findByRole('button', { name: 'More actions for parked bill A · 12' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: 'Customer left' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard bill' }))
    await waitFor(async () => expect(await parked()).toEqual([]))
  })

  it('Home shows parked bills and opens Sales', async () => {
    await sales.parkBill({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', note: '', draft: emptyDraft })
    useAppStore.setState({ destination: 'home' })
    render(<Home />)
    fireEvent.click(await screen.findByRole('button', { name: /1 parked bill/ }))
    expect(useAppStore.getState().destination).toBe('sales')
  })
})

describe('Erasing a fair with parked bills', () => {
  it('erases its parked bills with it', async () => {
    const { FairService } = await import('../src/services/masterData')
    const { DeletionService } = await import('../src/services/deletion')
    const fair = await new FairService(repository).create({ name: 'Spare Fair', location: '', startDate: '2027-01-01', endDate: '2027-01-02', status: 'active', defaultDiscountBps: 0, billBooks: ['A'] })
    await sales.parkBill({ fairId: fair.id, billBookCode: 'A', billNumber: '1', businessDate: '2027-01-01', note: '', draft: emptyDraft })
    await new DeletionService(repository).erase('Fair', fair.id)
    expect(await parked()).toEqual([])
  })
})

describe('Parked bills: review fixes', () => {
  const parkTwelve = () => sales.parkBill({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', note: '', draft: { ...emptyDraft, lines: [{ supplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, bundleShareBps: 0 }] } })

  it('while a parked bill is open, its fair, bill book and number can’t be changed', async () => {
    await parkTwelve()
    await openTill('13')
    fireEvent.click(screen.getByRole('button', { name: 'Resume bill A · 12' }))
    const bill = screen.getByRole('region', { name: 'Bill' })
    await within(bill).findByText('Bill A · 12')
    expect((within(bill).getByLabelText('Fair') as HTMLSelectElement).disabled).toBe(true)
    expect((within(bill).getByLabelText('Bill book') as HTMLSelectElement).disabled).toBe(true)
    expect((within(bill).getByLabelText('Bill number') as HTMLInputElement).disabled).toBe(true)
  })

  it('Edit last bill can’t be used while a parked bill is open, even an empty one', async () => {
    await sales.parkBill({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', note: '', draft: emptyDraft })
    await openTill('13')
    fireEvent.click(screen.getByRole('button', { name: 'Resume bill A · 12' }))
    const bill = screen.getByRole('region', { name: 'Bill' })
    await within(bill).findByText('Parked')
    expect(within(bill).getByRole('button', { name: 'Edit last bill' }).hasAttribute('disabled')).toBe(true)
  })

  it('a kept unsaved bill that points to a parked bill which is gone becomes a normal new bill', async () => {
    localStorage.setItem('onlycartoons.saleDraft', JSON.stringify({
      ...emptyDraft, fairId: shop.fairAId, billBook: 'A', date: '2026-12-20', parkedBillId: 'gone', billNumber: '12',
      lines: [{ supplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, bundleShareBps: 0 }],
    }))
    render(<Sales />)
    const bill = await screen.findByRole('region', { name: 'Bill' })
    await within(bill).findByText(/Test Book/)
    await waitFor(() => expect((within(bill).getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
    expect(within(bill).queryByText('Parked')).toBeNull()
    expect((within(bill).getByLabelText('Bill number') as HTMLInputElement).disabled).toBe(false)
  })

  it('a parked bill whose bill book no longer exists can’t be resumed', async () => {
    await sales.parkBill({ fairId: shop.fairAId, billBookCode: 'Z', billNumber: '5', businessDate: '2026-12-20', note: '', draft: emptyDraft })
    await openTill('12')
    fireEvent.click(screen.getByRole('button', { name: 'Resume bill Z · 5' }))
    expect(await screen.findByText(/bill book Z/i)).toBeTruthy()
    expect(within(screen.getByRole('region', { name: 'Bill' })).queryByText('Parked')).toBeNull()
  })

  it('saving a parked bill records which parked bill it came from', async () => {
    const saved = await parkTwelve()
    await sales.saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', lines: [line()], paymentMode: 'cash', parkedBillId: saved.id })
    const audits = (await repository.getAll('AuditLog')) as Rec<'AuditLog'>[]
    expect(audits.some((item) => item.entityId === saved.id && item.operation === 'parked-saved')).toBe(true)
  })
})
