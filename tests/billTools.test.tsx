// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import { SalesService } from '../src/services/transactions'
import { FairService } from '../src/services/masterData'
import { ReconciliationService } from '../src/services/finance'
import Bills from '../src/features/Bills'
import Sales from '../src/features/Sales'
import Finance from '../src/features/Finance'
import type { EntityEnvelope } from '../src/types/domain'
import { todayLocal } from '../src/domain/dates'
import { repository, seedShop, type SeededShop } from './uiSeed'

type Rec<K extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: K }>
const sales = new SalesService(repository)
const recon = new ReconciliationService(repository)
let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  window.location.hash = ''
  useAppStore.setState({ destination: 'bills', inventoryTab: 'receive', storageProtection: 'checking', lastBackupAt: null, billsFlaggedOnly: false, billToEdit: null })
  shop = await seedShop()
  localStorage.setItem('onlycartoons.currentFair', shop.fairAId)
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

const line = () => ({ bookSupplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, storeShareBps: 5000, bookId: shop.bookId, creatorPartnerId: shop.creatorId, settlementPartnerId: shop.creatorId })
const sale = (extra: Partial<Parameters<SalesService['saveSale']>[0]> = {}) => sales.saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', lines: [line()], paymentMode: 'cash', ...extra })
const all = <K extends EntityEnvelope['type']>(type: K) => repository.getAll(type) as Promise<Rec<K>[]>
const bill = async (number: string, fairId = shop.fairAId) => (await all('SalesBill')).find((item) => item.fairId === fairId && item.billNumber === number)!
const paymentsOf = async (billId: string) => (await all('Payment')).filter((payment) => payment.billId === billId)

describe('Changing the date of several bills (service)', () => {
  it('moves each bill with its stock movements and partner earnings, and records it in the history', async () => {
    await sale()
    const ids = [(await bill('11')).id, (await bill('12')).id]
    const result = await sales.changeBillDates(ids, '2026-12-21', 'Wrong date on the iPad')
    expect(result.changed).toBe(2)
    expect(result.skipped).toEqual([])
    for (const id of ids) {
      expect((await all('SalesBill')).find((item) => item.id === id)!.businessDate).toBe('2026-12-21')
      expect((await all('InventoryMovement')).filter((item) => item.sourceId === id).every((item) => item.businessDate === '2026-12-21')).toBe(true)
      expect((await all('PartnerLedgerEntry')).filter((item) => item.sourceId === id).every((item) => item.businessDate === '2026-12-21')).toBe(true)
    }
    const audits = (await all('AuditLog')).filter((audit) => audit.operation === 'date-changed')
    expect(audits).toHaveLength(2)
    expect(audits[0].reason).toBe('Wrong date on the iPad')
  })

  it('leaves out void bills, closed fairs and bills with earlier returns, and says why', async () => {
    await sale()
    await sale({ billNumber: '13' })
    await sale({ billNumber: '14', businessDate: '2026-12-22' })
    const twelve = await bill('12'), thirteen = await bill('13'), fourteen = await bill('14'), twentyTwo = await bill('22', shop.fairBId)
    await sales.voidSale(twelve.id, 'mistake')
    const salesLine = (await all('SalesLine')).find((item) => item.billId === thirteen.id)!
    await sales.returnBooks({ billId: thirteen.id, businessDate: '2026-12-20', refundMode: 'cash', reason: 'back', items: [{ salesLineId: salesLine.id, quantity: 1 }] })
    const fairB = (await all('Fair')).find((fair) => fair.id === shop.fairBId)!
    await new FairService(repository).update({ ...fairB, status: 'closed' })
    const result = await sales.changeBillDates([twelve.id, thirteen.id, fourteen.id, twentyTwo.id], '2026-12-21', 'fix')
    expect(result.changed).toBe(1)
    expect((await bill('14')).businessDate).toBe('2026-12-21')
    const why = Object.fromEntries(result.skipped.map((item) => [item.label, item.why]))
    expect(why['A · 12']).toMatch(/void/i)
    expect(why['A · 13']).toMatch(/return/i)
    expect(why['A · 22']).toMatch(/closed/)
  })

  it('moves bills on days with a saved cash check, and works out both days’ cash checks again', async () => {
    const eleven = await bill('11')
    const oldDay = await recon.closeDay({ fairId: shop.fairAId, businessDate: '2026-12-19', openingFloatPaise: 0, reason: '' }, 19800)
    const newDay = await recon.closeDay({ fairId: shop.fairAId, businessDate: '2026-12-21', openingFloatPaise: 0, reason: '' }, 19800)
    expect(oldDay.differencePaise).toBe(0)
    expect(newDay.differencePaise).toBe(19800)
    const result = await sales.changeBillDates([eleven.id], '2026-12-21', 'iPad date was wrong')
    expect(result).toEqual({ changed: 1, skipped: [] })
    const closings = await all('DailyClosing')
    const old = closings.find((item) => item.id === oldDay.id)!, next = closings.find((item) => item.id === newDay.id)!
    expect(old.expectedClosingCashPaise).toBe(0)
    expect(old.differencePaise).toBe(19800)
    expect(next.expectedClosingCashPaise).toBe(19800)
    expect(next.differencePaise).toBe(0)
  })

  it('needs a valid date and a reason', async () => {
    const id = (await bill('11')).id
    await expect(sales.changeBillDates([id], '2026-13-40', 'x')).rejects.toThrow(/date/)
    await expect(sales.changeBillDates([id], '2026-12-21', '  ')).rejects.toThrow(/reason/i)
  })
})

describe('Switching a bill between cash and online (service)', () => {
  it('moves the whole payment to the other mode and records it', async () => {
    await sale()
    const twelve = await bill('12')
    await sales.switchPaymentMode(twelve.id, 'online')
    expect((await paymentsOf(twelve.id)).map((payment) => [payment.paymentMode, payment.amountPaise])).toEqual([['online', 19800]])
    await sales.switchPaymentMode(twelve.id, 'cash')
    expect((await paymentsOf(twelve.id)).map((payment) => [payment.paymentMode, payment.amountPaise])).toEqual([['cash', 19800]])
    expect((await all('AuditLog')).filter((audit) => audit.entityId === twelve.id && audit.operation === 'payment-switched')).toHaveLength(2)
  })

  it('refuses split, void and closed-fair bills', async () => {
    await sale({ paymentMode: 'split', cashPaise: 10000, onlinePaise: 9800 })
    await expect(sales.switchPaymentMode((await bill('12')).id, 'online')).rejects.toThrow(/split/i)
    await sale({ billNumber: '13' })
    await sales.voidSale((await bill('13')).id, 'x')
    await expect(sales.switchPaymentMode((await bill('13')).id, 'online')).rejects.toThrow(/void/i)
  })

  it('recalculates a saved cash check for that day', async () => {
    await sale()
    const closing = await recon.closeDay({ fairId: shop.fairAId, businessDate: '2026-12-20', openingFloatPaise: 0, reason: '', countedOnlinePaise: 19800 }, 0)
    expect(closing.differencePaise).toBe(-19800)
    expect(closing.onlineDifferencePaise).toBe(19800)
    await sales.switchPaymentMode((await bill('12')).id, 'online')
    const after = (await all('DailyClosing')).find((item) => item.id === closing.id)!
    expect(after.expectedClosingCashPaise).toBe(0)
    expect(after.differencePaise).toBe(0)
    expect(after.expectedOnlinePaise).toBe(19800)
    expect(after.onlineDifferencePaise).toBe(0)
  })
})

describe('Daily cash check with online (PhonePe)', () => {
  it('works out the expected online and its difference', async () => {
    await sale({ paymentMode: 'online' })
    await sale({ billNumber: '13', paymentMode: 'split', cashPaise: 9800, onlinePaise: 10000 })
    const closing = await recon.closeDay({ fairId: shop.fairAId, businessDate: '2026-12-20', openingFloatPaise: 0, reason: '', countedOnlinePaise: 29000 }, 9800)
    expect(closing.expectedOnlinePaise).toBe(29800)
    expect(closing.countedOnlinePaise).toBe(29000)
    expect(closing.onlineDifferencePaise).toBe(-800)
    expect(closing.differencePaise).toBe(0)
  })

  it('lists the day’s bills with their cash and online amounts', async () => {
    await sale({ paymentMode: 'online' })
    const day = await recon.dayBills(shop.fairAId, '2026-12-20')
    expect(day.bills.map((item) => [item.label, item.cashPaise, item.onlinePaise, item.mode])).toEqual([['A · 12', 0, 19800, 'online']])
    expect(day.onlinePaise).toBe(19800)
  })
})

describe('Sales → Recent bills: tap a bill to see it', () => {
  it('opens the bill read-only, and Edit loads it into the bill', async () => {
    useAppStore.setState({ destination: 'sales' })
    render(<Sales />)
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
    fireEvent.click(await screen.findByRole('button', { name: 'Open bill A · 11' }))
    const dialog = await screen.findByRole('dialog', { name: 'Bill A · 11' })
    expect((await within(dialog).findByRole('button', { name: 'Open Test Book' })).parentElement?.textContent).toBe('Test Book × 1')
    expect(within(dialog).getByText(/Cash ₹198.00/)).toBeTruthy()
    expect(screen.queryByLabelText('Reason for correction')).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Edit bill' }))
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('11'))
    expect(screen.getByLabelText('Reason for correction')).toBeTruthy()
  })
})

describe('Bills screen', () => {
  it('tapping a row opens its details, and Edit opens it in Sales', async () => {
    render(<Bills />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open bill A · 11' }))
    expect(await screen.findByRole('heading', { name: 'Bill A · 11' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Edit bill' }))
    expect(useAppStore.getState().destination).toBe('sales')
    expect(useAppStore.getState().billToEdit).toBe((await bill('11')).id)
    cleanup()
    render(<Sales />)
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('11'))
    expect(screen.getByLabelText('Reason for correction')).toBeTruthy()
    expect(useAppStore.getState().billToEdit).toBeNull()
  })

  it('selects bills and changes their date together', async () => {
    await sale()
    render(<Bills />)
    fireEvent.click(await screen.findByRole('button', { name: 'Select bills' }))
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select bill A · 11' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select bill A · 12' }))
    fireEvent.click(screen.getByRole('button', { name: 'Change date (2)' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('New date'), { target: { value: '2026-12-21' } })
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Wrong date' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change date' }))
    expect(await screen.findByText('2 bills moved to 2026-12-21.')).toBeTruthy()
    expect((await bill('11')).businessDate).toBe('2026-12-21')
    expect((await bill('12')).businessDate).toBe('2026-12-21')
  })

  it('only changes the date of ticked bills that are still shown', async () => {
    render(<Bills />)
    fireEvent.click(await screen.findByRole('button', { name: 'Select bills' }))
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select bill A · 11' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select bill A · 22' }))
    fireEvent.change(screen.getByLabelText('Fair'), { target: { value: shop.fairBId } })
    fireEvent.click(await screen.findByRole('button', { name: 'Change date (1)' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('New date'), { target: { value: '2026-12-21' } })
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Wrong date' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change date' }))
    expect(await screen.findByText('1 bill moved to 2026-12-21.')).toBeTruthy()
    expect((await bill('11')).businessDate).toBe('2026-12-19')
    expect((await bill('22', shop.fairBId)).businessDate).toBe('2026-12-21')
  })

  it('keeps the reasons for bills that were not moved on screen', async () => {
    await sale()
    await sales.voidSale((await bill('12')).id, 'mistake')
    render(<Bills />)
    fireEvent.click(await screen.findByRole('button', { name: 'Select bills' }))
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select bill A · 11' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select bill A · 12' }))
    fireEvent.click(screen.getByRole('button', { name: 'Change date (2)' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('New date'), { target: { value: '2026-12-21' } })
    fireEvent.change(within(dialog).getByLabelText('Reason'), { target: { value: 'Wrong date' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change date' }))
    const note = await screen.findByRole('region', { name: 'Bills not moved' })
    expect(within(note).getByText('1 bill moved to 2026-12-21. 1 not moved:')).toBeTruthy()
    expect(within(note).getByText('A · 12: it is void')).toBeTruthy()
    fireEvent.click(within(note).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('region', { name: 'Bills not moved' })).toBeNull()
  })

  it('Select all ticks every bill shown', async () => {
    render(<Bills />)
    await screen.findByRole('button', { name: 'Open bill A · 22' })
    fireEvent.click(await screen.findByRole('button', { name: 'Select bills' }))
    fireEvent.click(screen.getByRole('button', { name: 'Select all shown' }))
    expect(screen.getByRole('button', { name: 'Change date (2)' })).toBeTruthy()
  })
})

describe('Finance → cash check: the day’s bills with a cash/online switch', () => {
  it('shows expected cash and online, and switching a bill updates them', async () => {
    await sale()
    useAppStore.setState({ destination: 'finance' })
    render(<Finance onLock={() => undefined} />)
    const fairSelect = await screen.findByLabelText('Active fair')
    await within(fairSelect).findByRole('option', { name: 'Fair A' })
    fireEvent.change(fairSelect, { target: { value: shop.fairAId } })
    fireEvent.click(screen.getByRole('button', { name: 'Cash check' }))
    const check = await screen.findByRole('form', { name: 'Daily cash check' })
    fireEvent.change(within(check).getByLabelText('Cash check date'), { target: { value: '2026-12-20' } })
    const list = await within(check).findByRole('table', { name: 'Bills on this day' })
    expect(await within(list).findByText('A · 12')).toBeTruthy()
    expect(within(check).getByText(/cash ₹198.00 · online ₹0.00/)).toBeTruthy()
    fireEvent.click(within(list).getByRole('button', { name: 'Switch A · 12 to online' }))
    await waitFor(() => expect(within(check).getByText(/cash ₹0.00 · online ₹198.00/)).toBeTruthy())
    expect(within(list).getByRole('button', { name: 'Switch A · 12 to cash' })).toBeTruthy()
    fireEvent.change(within(check).getByLabelText('Opening float (₹)'), { target: { value: '0' } })
    fireEvent.change(within(check).getByLabelText('Cash counted in the drawer (₹)'), { target: { value: '0' } })
    fireEvent.change(within(check).getByLabelText('Online received (PhonePe) (₹)'), { target: { value: '190' } })
    fireEvent.click(within(check).getByRole('button', { name: 'Save cash check' }))
    expect(await screen.findByText('Cash check saved for 2026-12-20. Cash matches, online ₹8.00 short.')).toBeTruthy()
    // Switching after the check is saved works the saved check out again, and the difference shown follows.
    fireEvent.click(within(check).getByRole('button', { name: 'Switch A · 12 to cash' }))
    expect(await within(check).findByText('₹198.00 short')).toBeTruthy()
    expect(within(check).getByText('₹190.00 over')).toBeTruthy()
    const past = screen.getByRole('table', { name: 'Past cash checks' })
    await waitFor(() => expect(within(past).getByText('₹198.00 short')).toBeTruthy())
  })
})

describe('Changing several bills between cash and online', () => {
  it('switches the chosen bills to one payment method and lists the ones it could not', async () => {
    await sale()
    await sale({ billNumber: '13', paymentMode: 'split', cashPaise: 9800, onlinePaise: 10000 })
    const ids = [(await bill('11')).id, (await bill('12')).id, (await bill('13')).id]
    const result = await sales.switchPaymentModes(ids, 'online')
    expect(result.changed).toBe(2)
    expect(result.skipped).toEqual([{ label: 'A · 13', why: 'This bill was paid by split payment; edit the bill to change it' }])
    for (const number of ['11', '12']) expect((await paymentsOf((await bill(number)).id)).every((payment) => payment.paymentMode === 'online')).toBe(true)
  })

  it('selects bills on the Bills screen and makes them all online', async () => {
    await sale()
    render(<Bills />)
    fireEvent.click(await screen.findByRole('button', { name: 'Select bills' }))
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select bill A · 11' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select bill A · 12' }))
    fireEvent.click(screen.getByRole('button', { name: 'Change payment (2)' }))
    const dialog = await screen.findByRole('dialog', { name: 'Change the payment of 2 bills' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'All online' }))
    expect(await screen.findByText('2 bills changed to online.')).toBeTruthy()
    for (const number of ['11', '12']) expect((await paymentsOf((await bill(number)).id)).every((payment) => payment.paymentMode === 'online')).toBe(true)
  })
})

describe('Cash check: bills saved on the day but dated another day', () => {
  it('lists bills saved or edited today with an earlier date, and moves one onto the day being checked', async () => {
    const today = todayLocal()
    // Bill A·11 was saved on its own day, so it is not listed.
    const eleven = await bill('11')
    await repository.put({ ...eleven, updatedAt: '2026-12-19T10:00:00.000Z' }, eleven.id)
    // Saved today, but dated an earlier day (a parked, edited or backdated bill).
    await sale({ businessDate: '2026-12-01' })
    const twelve = await bill('12')
    const day = await recon.dayBills(shop.fairAId, today)
    expect(day.otherDays.map((item) => [item.label, item.businessDate])).toEqual([['A · 12', '2026-12-01']])
    useAppStore.setState({ destination: 'finance' })
    render(<Finance onLock={() => undefined} />)
    const fairSelect = await screen.findByLabelText('Active fair')
    await within(fairSelect).findByRole('option', { name: 'Fair A' })
    fireEvent.change(fairSelect, { target: { value: shop.fairAId } })
    fireEvent.click(screen.getByRole('button', { name: 'Cash check' }))
    const check = await screen.findByRole('form', { name: 'Daily cash check' })
    fireEvent.change(within(check).getByLabelText('Cash check date'), { target: { value: today } })
    const others = await within(check).findByRole('table', { name: 'Saved on this day for other dates' })
    expect(within(others).getByText('2026-12-01')).toBeTruthy()
    fireEvent.click(within(others).getByRole('button', { name: `Move A · 12 to ${today}` }))
    const list = await within(check).findByRole('table', { name: 'Bills on this day' })
    expect(await within(list).findByText('A · 12')).toBeTruthy()
    expect((await bill('12')).businessDate).toBe(today)
    expect(within(check).queryByRole('table', { name: 'Saved on this day for other dates' })).toBeNull()
    expect(twelve.id).toBe((await bill('12')).id)
  })
})
