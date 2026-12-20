// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import { SalesService } from '../src/services/transactions'
import { FairService } from '../src/services/masterData'
import { filterBills } from '../src/domain/billSearch'
import Bills from '../src/features/Bills'
import Sales from '../src/features/Sales'
import Home from '../src/features/Home'
import type { EntityEnvelope } from '../src/types/domain'
import { repository, seedShop, type SeededShop } from './uiSeed'

type Rec<K extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: K }>
const sales = new SalesService(repository)
let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  window.location.hash = ''
  useAppStore.setState({ destination: 'bills', inventoryTab: 'receive', storageProtection: 'checking', lastBackupAt: null, billsFlaggedOnly: false })
  shop = await seedShop()
  localStorage.setItem('onlycartoons.currentFair', shop.fairAId)
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

const bills = () => repository.getAll('SalesBill') as Promise<Rec<'SalesBill'>[]>
const billNumbered = async (number: string) => (await bills()).find((bill) => bill.billNumber === number)!
const audits = () => repository.getAll('AuditLog') as Promise<Rec<'AuditLog'>[]>

describe('Flag a bill for review (service)', () => {
  it('stores the note and when it was flagged, and records it in the bill’s history', async () => {
    const bill = await billNumbered('11')
    await sales.flagForReview(bill.id, '  Customer paid ₹50 short  ')
    const flagged = await billNumbered('11')
    expect(flagged.review?.note).toBe('Customer paid ₹50 short')
    expect(flagged.review?.flaggedAt).toBeTruthy()
    expect(flagged.netSalePaise).toBe(bill.netSalePaise)
    const audit = (await audits()).find((item) => item.entityId === bill.id && item.operation === 'review-flagged')
    expect(audit?.reason).toBe('Customer paid ₹50 short')
  })

  it('needs no note, and flagging again changes the note', async () => {
    const bill = await billNumbered('11')
    await sales.flagForReview(bill.id, '')
    expect((await billNumbered('11')).review?.note).toBe('')
    await sales.flagForReview(bill.id, 'Check the UPI reference')
    expect((await billNumbered('11')).review?.note).toBe('Check the UPI reference')
  })

  it('works on a void bill and on a closed fair, since it changes no money or stock', async () => {
    const bill = await billNumbered('11')
    await sales.voidSale(bill.id, 'Wrong book')
    await sales.flagForReview(bill.id, 'Was this void right?')
    expect((await billNumbered('11')).review?.note).toBe('Was this void right?')

    const other = await billNumbered('22')
    const fairs = new FairService(repository)
    const fairB = ((await repository.getAll('Fair')) as Rec<'Fair'>[]).find((fair) => fair.id === shop.fairBId)!
    await fairs.update({ ...fairB, status: 'closed' })
    await sales.flagForReview(other.id, 'Check after closing')
    expect((await billNumbered('22')).review?.note).toBe('Check after closing')
  })

  it('Mark reviewed clears the flag and keeps what was done in the history', async () => {
    const bill = await billNumbered('11')
    await sales.flagForReview(bill.id, 'Customer paid ₹50 short')
    await sales.markReviewed(bill.id, 'Collected the ₹50')
    expect((await billNumbered('11')).review).toBeUndefined()
    const audit = (await audits()).find((item) => item.entityId === bill.id && item.operation === 'reviewed')
    expect(audit?.reason).toBe('Collected the ₹50')
    await sales.flagForReview(bill.id, 'Again')
    await sales.markReviewed(bill.id, '')
    expect((await audits()).filter((item) => item.entityId === bill.id && item.operation === 'reviewed').map((item) => item.reason)).toContain('Reviewed')
  })

  it('refuses to mark a bill reviewed that isn’t flagged', async () => {
    const bill = await billNumbered('11')
    await expect(sales.markReviewed(bill.id, '')).rejects.toThrow('not flagged')
  })

  it('editing a flagged bill keeps the flag', async () => {
    const bill = await billNumbered('11')
    await sales.flagForReview(bill.id, 'Check price')
    await sales.saveSale({
      editingBillId: bill.id, correctionReason: 'Price fixed', fairId: shop.fairAId, billBookCode: 'A', billNumber: '11', businessDate: '2026-12-19',
      lines: [{ bookSupplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 20000, storeShareBps: 5000, bookId: shop.bookId, creatorPartnerId: shop.creatorId, settlementPartnerId: shop.creatorId }],
      paymentMode: 'cash',
    })
    const edited = await billNumbered('11')
    expect(edited.netSalePaise).toBe(20000)
    expect(edited.review?.note).toBe('Check price')
  })

  it('the bill search can show only flagged bills', async () => {
    const bill = await billNumbered('11')
    await sales.flagForReview(bill.id, 'x')
    const all = await bills()
    expect(filterBills(all, {}).length).toBe(2)
    expect(filterBills(all, { flagged: true }).map((item) => item.billNumber)).toEqual(['11'])
  })
})

describe('Flag a bill for review (screens)', () => {
  it('Bills: flag from the bill’s details, filter to flagged bills, then mark reviewed', async () => {
    render(<Bills />)
    fireEvent.click(await screen.findByRole('button', { name: 'Details for bill A · 11' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Flag for review' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/What needs checking/), { target: { value: 'Customer paid ₹50 short' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Flag bill' }))
    expect(await screen.findByText(/^Flagged for review · \d{4}/)).toBeTruthy()
    expect(screen.getAllByText('Customer paid ₹50 short').length).toBeGreaterThan(0)
    await waitFor(async () => expect((await billNumbered('11')).review?.note).toBe('Customer paid ₹50 short'))

    fireEvent.click(screen.getByRole('button', { name: /Flagged only/ }))
    await screen.findByText('1 bill')
    expect(screen.queryByRole('button', { name: 'Details for bill A · 22' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Mark reviewed' }))
    const done = await screen.findByRole('dialog')
    fireEvent.change(within(done).getByLabelText(/What was done/), { target: { value: 'Collected it' } })
    fireEvent.click(within(done).getByRole('button', { name: 'Mark reviewed' }))
    await waitFor(async () => expect((await billNumbered('11')).review).toBeUndefined())
    await screen.findByText('0 bills')
  })

  it('Sales: the ⋯ menu on a recent bill flags it', async () => {
    useAppStore.setState({ destination: 'sales' })
    render(<Sales />)
    fireEvent.click(await screen.findByRole('button', { name: 'More actions for bill A · 11' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Flag for review' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText(/What needs checking/), { target: { value: 'Ask Kamesh about this price' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Flag bill' }))
    await waitFor(async () => expect((await billNumbered('11')).review?.note).toBe('Ask Kamesh about this price'))
    const recent = screen.getByRole('heading', { name: 'Recent bills' }).closest('[data-slot="card"]') as HTMLElement
    expect(await within(recent).findByText('Review')).toBeTruthy()
  })

  it('Home shows how many bills are waiting for review and opens Bills on them', async () => {
    await sales.flagForReview((await billNumbered('11')).id, 'x')
    await sales.flagForReview((await billNumbered('22')).id, 'y')
    useAppStore.setState({ destination: 'home' })
    render(<Home />)
    fireEvent.click(await screen.findByRole('button', { name: /2 bills to review/ }))
    expect(useAppStore.getState().destination).toBe('bills')
    expect(useAppStore.getState().billsFlaggedOnly).toBe(true)
    cleanup()
    render(<Bills />)
    await screen.findByText('2 bills')
    expect(screen.getByRole('button', { name: /Flagged only/ }).getAttribute('aria-pressed')).toBe('true')
    expect(useAppStore.getState().billsFlaggedOnly).toBe(false)
  })
})
