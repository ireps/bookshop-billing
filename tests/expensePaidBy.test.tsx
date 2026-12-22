// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import Finance from '../src/features/Finance'
import { PartnerService } from '../src/services/masterData'
import { ExpenseService, FinancialService, ReconciliationService as ClosingService } from '../src/services/finance'
import { FinanceReportService } from '../src/services/financeReports'
import type { EntityEnvelope } from '../src/types/domain'
import { repository, seedShop, type SeededShop } from './uiSeed'

type Expense = Extract<EntityEnvelope, { type: 'Expense' }>
let shop: SeededShop
let memberTwoId: string

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  useAppStore.setState({ destination: 'finance' })
  shop = await seedShop()
  const partners = new PartnerService(repository)
  const creator = (await partners.list()).find((partner) => partner.id === shop.creatorId)!
  await partners.update({ ...creator, member: true }, 'Founder')
  memberTwoId = (await partners.create({ name: 'Member Two', partnerType: 'creator', contact: '', notes: '', defaultStoreShareBps: 5000, active: true, member: true })).id
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

const stallRent = (extra: Partial<Expense> = {}) => new ExpenseService(repository).create({
  fairId: shop.fairAId, businessDate: '2026-12-19', category: 'stall', amountPaise: 50000, paymentMode: 'cash', paidBy: 'OnlyCartoons',
  chargeType: 'overhead', partnerId: null, reason: '', notes: '', ...extra,
})

describe('Who paid an expense', () => {
  it('a member who paid from their own pocket gets it back in the profit split', async () => {
    await stallRent({ paidBy: 'Member Two', paidByPartnerId: memberTwoId })
    const split = await new FinancialService(repository).profitSplit(shop.fairAId)
    const two = split.members.find((member) => member.partnerId === memberTwoId)!
    const one = split.members.find((member) => member.partnerId === shop.creatorId)!
    expect(two.expensesPaidPaise).toBe(50000)
    expect(one.expensesPaidPaise).toBe(0)
    // The expense still lowers the shared result for everyone.
    expect(split.sharedProfitPaise).toBe((await new FinancialService(repository).salesSummary(shop.fairAId)).operatingResultPaise)
    expect(two.totalPaise).toBe(two.ownSalesPaise + two.profitSharePaise + 50000)
  })

  it('an expense a member paid does not come out of the shop’s cash', async () => {
    await stallRent({ paidBy: 'Member Two', paidByPartnerId: memberTwoId })
    await stallRent({ amountPaise: 1000 })
    const closing = await new ClosingService(repository).closeDay({ fairId: shop.fairAId, businessDate: '2026-12-19', openingFloatPaise: 0, reason: '' }, 18800)
    // ₹198 from bill A·11, less only the ₹10 the shop paid.
    expect(closing.expectedClosingCashPaise).toBe(18800)
    const report = await new FinanceReportService(repository).build(shop.fairAId)
    expect(report.collections.expensesCashPaise).toBe(1000)
    expect(report.collections.memberPaidExpensesPaise).toBe(50000)
  })

  it('records who paid from the expense form and shows it in the ledger and profit split', async () => {
    render(<Finance onLock={() => undefined} />)
    const fairSelect = await screen.findByLabelText('Active fair')
    await within(fairSelect).findByRole('option', { name: 'Fair A' })
    fireEvent.change(fairSelect, { target: { value: shop.fairAId } })
    fireEvent.click(screen.getByRole('button', { name: 'Expenses' }))
    fireEvent.change(await screen.findByLabelText('Amount in rupees'), { target: { value: '500' } })
    const paidBy = screen.getByLabelText('Paid by') as HTMLSelectElement
    expect(paidBy.value).toBe('')
    expect(await within(paidBy).findByRole('option', { name: 'Member Two (own money)' })).toBeTruthy()
    fireEvent.change(paidBy, { target: { value: memberTwoId } })
    // A member's own money is not shop cash or online, so the method isn't asked.
    expect(screen.queryByLabelText('Payment method')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save expense' }))
    expect(await screen.findByText('Expense saved.')).toBeTruthy()
    await waitFor(async () => {
      const [expense] = await repository.getAll('Expense') as Expense[]
      expect(expense.paidByPartnerId).toBe(memberTwoId)
      expect(expense.paidBy).toBe('Member Two')
    })
    expect(await screen.findByText('Paid by Member Two')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Overview' }))
    const table = await screen.findByRole('table', { name: 'Profit split' })
    expect(within(table).getByRole('columnheader', { name: 'Expenses paid back' })).toBeTruthy()
    const row = (await within(table).findByText('Member Two')).closest('tr')!
    expect(row.textContent).toContain('₹500.00')
  })
})

describe('Who paid an expense: review fixes', () => {
  it('a member-paid expense can be deleted on a cash-checked day, since it is not in the check', async () => {
    const expense = await stallRent({ paidBy: 'Member Two', paidByPartnerId: memberTwoId })
    await new ClosingService(repository).closeDay({ fairId: shop.fairAId, businessDate: '2026-12-19', openingFloatPaise: 0, reason: '' }, 19800)
    const { DeletionService } = await import('../src/services/deletion')
    const preview = await new DeletionService(repository).plan('Expense', expense.id)
    expect(preview.blocked).toBeUndefined()
  })

  it('a partner who paid an expense cannot be deleted', async () => {
    await stallRent({ paidBy: 'Member Two', paidByPartnerId: memberTwoId })
    const { DeletionService } = await import('../src/services/deletion')
    const preview = await new DeletionService(repository).plan('Partner', memberTwoId)
    expect(preview.blocked).toMatch(/expenses/)
  })

  it('a payer who is no longer a member is still paid back, with no share of the profit', async () => {
    await stallRent({ paidBy: 'Member Two', paidByPartnerId: memberTwoId })
    const partners = new PartnerService(repository)
    const two = (await partners.list()).find((partner) => partner.id === memberTwoId)!
    await partners.update({ ...two, member: false }, 'Left')
    const split = await new FinancialService(repository).profitSplit(shop.fairAId)
    const row = split.members.find((member) => member.partnerId === memberTwoId)!
    expect(row.expensesPaidPaise).toBe(50000)
    expect(row.profitSharePaise).toBe(0)
    // The result is still split between the members only.
    expect(split.members.find((member) => member.partnerId === shop.creatorId)!.profitSharePaise).toBe(split.sharedProfitPaise)
  })

  it('changing who paid an expense works out a saved cash check again', async () => {
    const expense = await stallRent({ amountPaise: 5000 })
    const closing = await new ClosingService(repository).closeDay({ fairId: shop.fairAId, businessDate: '2026-12-19', openingFloatPaise: 0, reason: '' }, 14800)
    expect(closing.expectedClosingCashPaise).toBe(14800)
    const { type: _type, id: _id, updatedAt: _updated, ...input } = expense
    await new ExpenseService(repository).update(expense.id, { ...input, paidBy: 'Member Two', paidByPartnerId: memberTwoId }, 'Member Two paid it')
    const after = (await repository.getAll('DailyClosing') as Extract<EntityEnvelope, { type: 'DailyClosing' }>[]).find((item) => item.id === closing.id)!
    expect(after.expectedClosingCashPaise).toBe(19800)
    expect(after.differencePaise).toBe(14800 - 19800)
  })
})
