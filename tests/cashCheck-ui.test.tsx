// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import Finance from '../src/features/Finance'
import { SalesService } from '../src/services/transactions'
import { ExpenseService, ReconciliationService } from '../src/services/finance'
import { repository, seedShop, type SeededShop } from './uiSeed'

let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  useAppStore.setState({ destination: 'finance' })
  shop = await seedShop()
})

afterEach(async () => {
  cleanup()
  // Let reloads started by the last action finish before the next test deletes the database.
  await new Promise((resolve) => setTimeout(resolve, 150))
})

const sell = (billNumber: string, extra: Record<string, unknown> = {}) => new SalesService(repository).saveSale({
  fairId: shop.fairAId, billBookCode: 'A', billNumber, businessDate: '2026-12-19', paymentMode: 'cash',
  lines: [{ bookSupplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800 }], ...extra,
})

async function openCashCheck(date = '2026-12-19') {
  render(<Finance onLock={() => undefined} />)
  const fairSelect = await screen.findByLabelText('Active fair')
  await within(fairSelect).findByRole('option', { name: 'Fair A' })
  fireEvent.change(fairSelect, { target: { value: shop.fairAId } })
  fireEvent.click(screen.getByRole('button', { name: 'Cash check' }))
  const check = await screen.findByRole('form', { name: 'Daily cash check' })
  fireEvent.change(within(check).getByLabelText('Cash check date'), { target: { value: date } })
  return check
}

describe('Daily cash check, reworked', () => {
  it('has its own tab, apart from partner settlements', async () => {
    const check = await openCashCheck()
    expect(check).toBeTruthy()
    expect(screen.queryByLabelText('Settlement date')).toBeNull()
  })

  it('lists the day’s bills in bill-book and number order', async () => {
    await sell('2')
    await sell('10')
    await sell('3', { billBookCode: 'B' })
    const check = await openCashCheck()
    const list = await within(check).findByRole('table', { name: 'Bills on this day' })
    await within(list).findByText('A · 10')
    const order = within(list).getAllByRole('row').slice(1).map((row) => row.querySelector('td')?.textContent)
    expect(order).toEqual(['A · 2', 'A · 10', 'A · 11', 'B · 3'])
  })

  it('shows how the expected cash is made up, and the difference as you type', async () => {
    await new ExpenseService(repository).create({ fairId: shop.fairAId, businessDate: '2026-12-19', category: 'food', amountPaise: 3000, paymentMode: 'cash', paidBy: 'OnlyCartoons', chargeType: 'overhead', partnerId: null, reason: '', notes: '' })
    const check = await openCashCheck()
    const sums = await within(check).findByRole('table', { name: 'Expected cash' })
    await within(sums).findByText('₹198.00')
    expect(within(sums).getByText('Cash spent on expenses')).toBeTruthy()
    fireEvent.change(within(check).getByLabelText('Opening float (₹)'), { target: { value: '500' } })
    // ₹500 float + ₹198 cash bill − ₹30 food.
    await waitFor(() => expect(within(sums).getByText('₹668.00')).toBeTruthy())
    fireEvent.change(within(check).getByLabelText('Cash counted in the drawer (₹)'), { target: { value: '650' } })
    expect(await within(check).findByText('₹18.00 short')).toBeTruthy()
    fireEvent.change(within(check).getByLabelText('Cash counted in the drawer (₹)'), { target: { value: '668' } })
    expect(await within(check).findByText('Cash matches')).toBeTruthy()
    fireEvent.click(within(check).getByRole('button', { name: 'Save cash check' }))
    expect(await screen.findByText('Cash check saved for 2026-12-19. Cash matches.')).toBeTruthy()
  })

  it('opens a day that was already checked with its figures, to update with a reason', async () => {
    await new ReconciliationService(repository).closeDay({ fairId: shop.fairAId, businessDate: '2026-12-19', openingFloatPaise: 10000, reason: '' }, 29000)
    const check = await openCashCheck()
    await waitFor(() => expect((within(check).getByLabelText('Cash counted in the drawer (₹)') as HTMLInputElement).value).toBe('290.00'))
    expect(within(check).getByText('Checked')).toBeTruthy()
    const update = within(check).getByRole('button', { name: 'Update cash check' }) as HTMLButtonElement
    expect(update.disabled).toBe(true)
    fireEvent.change(within(check).getByLabelText('Cash counted in the drawer (₹)'), { target: { value: '298' } })
    fireEvent.change(within(check).getByLabelText('Reason for the change'), { target: { value: 'Recounted' } })
    fireEvent.click(update)
    expect(await screen.findByText(/Cash check updated for 2026-12-19/)).toBeTruthy()
  })

  it('lists past checks newest first; tapping one opens that day', async () => {
    const recon = new ReconciliationService(repository)
    await recon.closeDay({ fairId: shop.fairAId, businessDate: '2026-12-18', openingFloatPaise: 0, reason: '' }, 0)
    await recon.closeDay({ fairId: shop.fairAId, businessDate: '2026-12-19', openingFloatPaise: 0, reason: '' }, 19000)
    const check = await openCashCheck('2026-12-20')
    const past = await screen.findByRole('table', { name: 'Past cash checks' })
    await within(past).findByText('2026-12-18')
    const dates = within(past).getAllByRole('row').slice(1).map((row) => row.querySelector('td')?.textContent)
    expect(dates[0]).toContain('2026-12-19')
    expect(within(past).getByText('₹8.00 short')).toBeTruthy()
    fireEvent.click(within(past).getByRole('button', { name: 'Open the cash check of 2026-12-19' }))
    await waitFor(() => expect((within(check).getByLabelText('Cash check date') as HTMLInputElement).value).toBe('2026-12-19'))
  })

  it('steps to the previous and next day', async () => {
    const check = await openCashCheck()
    fireEvent.click(within(check).getByRole('button', { name: 'Previous day' }))
    expect((within(check).getByLabelText('Cash check date') as HTMLInputElement).value).toBe('2026-12-18')
    fireEvent.click(within(check).getByRole('button', { name: 'Next day' }))
    fireEvent.click(within(check).getByRole('button', { name: 'Next day' }))
    expect((within(check).getByLabelText('Cash check date') as HTMLInputElement).value).toBe('2026-12-20')
  })
})

describe('Daily cash check: review fixes', () => {
  it('a check saved before more sales can be updated, and says the records changed', async () => {
    await new ReconciliationService(repository).closeDay({ fairId: shop.fairAId, businessDate: '2026-12-19', openingFloatPaise: 0, reason: '' }, 19800)
    await sell('12')
    const check = await openCashCheck()
    expect(await within(check).findByText(/Records changed since this check was saved/)).toBeTruthy()
    fireEvent.change(within(check).getByLabelText('Reason for the change'), { target: { value: 'Late bill' } })
    expect((within(check).getByRole('button', { name: 'Update cash check' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('clears the reason after an update', async () => {
    await new ReconciliationService(repository).closeDay({ fairId: shop.fairAId, businessDate: '2026-12-19', openingFloatPaise: 0, reason: '' }, 19000)
    const check = await openCashCheck()
    await waitFor(() => expect((within(check).getByLabelText('Cash counted in the drawer (₹)') as HTMLInputElement).value).toBe('190.00'))
    fireEvent.change(within(check).getByLabelText('Cash counted in the drawer (₹)'), { target: { value: '198' } })
    fireEvent.change(within(check).getByLabelText('Reason for the change'), { target: { value: 'Recounted' } })
    fireEvent.click(within(check).getByRole('button', { name: 'Update cash check' }))
    expect(await screen.findByText(/Cash check updated/)).toBeTruthy()
    await waitFor(() => expect((within(check).getByLabelText('Reason for the change') as HTMLInputElement).value).toBe(''))
    await waitFor(() => expect(within(check).queryByText(/Records changed since this check was saved/)).toBeNull())
  })

  it('deleting the open day’s check empties its boxes', async () => {
    await new ReconciliationService(repository).closeDay({ fairId: shop.fairAId, businessDate: '2026-12-19', openingFloatPaise: 0, reason: '' }, 19000)
    const check = await openCashCheck()
    await waitFor(() => expect((within(check).getByLabelText('Cash counted in the drawer (₹)') as HTMLInputElement).value).toBe('190.00'))
    const past = screen.getByRole('table', { name: 'Past cash checks' })
    fireEvent.click(within(past).getByRole('button', { name: 'More actions for cash check of 2026-12-19' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete cash check of 2026-12-19' }))
    const dialog = await screen.findByRole('dialog')
    const reason = within(dialog).queryByLabelText(/Reason/)
    if (reason) fireEvent.change(reason, { target: { value: 'Wrong' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete for good' }))
    await waitFor(() => expect((within(check).getByLabelText('Cash counted in the drawer (₹)') as HTMLInputElement).value).toBe(''))
    expect(within(check).getByText('Not checked yet')).toBeTruthy()
  })

  it('says when an amount is not valid', async () => {
    const check = await openCashCheck()
    fireEvent.change(await within(check).findByLabelText('Cash counted in the drawer (₹)'), { target: { value: '-5' } })
    expect(await within(check).findByText('Enter an amount in rupees (0 or more)')).toBeTruthy()
  })

  it('messages about a blocking cash check point to the Cash check tab', async () => {
    const { readFileSync } = await import('node:fs')
    for (const file of ['src/services/transactions.ts', 'src/services/deletion.ts']) expect(readFileSync(file, 'utf8')).not.toContain('Finance → Settlements')
  })
})
