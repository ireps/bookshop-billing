// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ScopedBills } from '../src/features/partners/reportSections'
import { CreatorMoney } from '../src/features/partners/CreatorSections'
import type { ScopedBill } from '../src/services/creatorReport'

afterEach(() => cleanup())

const bill = (index: number): ScopedBill => ({
  billId: `b${index}`, label: `A · ${index}`, fairId: 'f', fairName: 'Fair A', date: '2026-12-20', status: 'posted',
  copies: 1, returnedCopies: 0, amountPaise: 19800, titles: ['Test Book'], bookIds: ['book'], record: {} as ScopedBill['record'],
})

describe('Long lists on the partner and book pages', () => {
  it('shows 100 bills at a time, with Show more', () => {
    render(<ScopedBills bills={Array.from({ length: 250 }, (_, index) => bill(index))} name="Creator One" onMessage={vi.fn()} />)
    const rows = () => within(screen.getByRole('table', { name: 'Bills with these books' })).getAllByRole('button', { name: /^Open bill/ })
    expect(rows()).toHaveLength(100)
    expect(screen.getByRole('heading', { name: '250 bills' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show 100 more (150 not shown)' }))
    expect(rows()).toHaveLength(200)
    fireEvent.click(screen.getByRole('button', { name: 'Show 50 more (50 not shown)' }))
    expect(rows()).toHaveLength(250)
    expect(screen.queryByRole('button', { name: /^Show \d+ more/ })).toBeNull()
  })
  it('a long statement shows the latest 100 entries, with Show earlier', () => {
    const statement = Array.from({ length: 130 }, (_, index) => ({ date: '2026-12-20', fairName: 'Fair A', description: `Sale ${index}`, amountPaise: 100, balancePaise: 100 * (index + 1) }))
    const report = { name: 'Creator One', money: { earningsPaise: 13000, chargesPaise: 0, paidPaise: 0, receivedPaise: 0, balancePaise: 13000, statement } }
    render(<CreatorMoney report={report as never} scope="Fair A" locked={false} onUnlock={vi.fn()} onRecordPayment={vi.fn()} onMessage={vi.fn()} />)
    const table = () => screen.getByRole('table', { name: 'Statement' })
    expect(within(table()).queryByText('Sale 29')).toBeNull()
    expect(within(table()).getByText('Sale 30')).toBeTruthy()
    expect(within(table()).getByText('Sale 129')).toBeTruthy()
    expect(screen.getByText('30 earlier entries not shown. Download CSV has them all.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show 30 earlier' }))
    expect(within(table()).getByText('Sale 0')).toBeTruthy()
  })
})
