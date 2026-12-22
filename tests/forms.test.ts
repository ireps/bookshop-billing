import { describe, expect, it } from 'vitest'
import {
  bookFormSchema, cashCheckFormSchema, expenseFormSchema, fairFormSchema, partnerFormSchema, percentToBps, rupeesToPaise,
  settlementFormSchema, settingsFormSchema, supplyFormSchema,
} from '../src/forms/schemas'

const errors = (result: { success: boolean; error?: { issues: Array<{ path: PropertyKey[]; message: string }> } }) =>
  Object.fromEntries((result.error?.issues ?? []).map((issue) => [issue.path.join('.'), issue.message]))

describe('Form value helpers', () => {
  it('turns rupees typed by the user into whole paise', () => {
    expect(rupeesToPaise('12.5')).toBe(1250)
    expect(rupeesToPaise(' 199.99 ')).toBe(19999)
    expect(rupeesToPaise('0.1')).toBe(10)
    expect(rupeesToPaise('.5')).toBe(50)
    expect(rupeesToPaise('.')).toBeUndefined()
    expect(rupeesToPaise('12.345')).toBeUndefined()
    expect(rupeesToPaise('-1')).toBeUndefined()
    expect(rupeesToPaise('')).toBeUndefined()
    expect(rupeesToPaise('abc')).toBeUndefined()
  })

  it('turns a percentage into basis points', () => {
    expect(percentToBps('12.5')).toBe(1250)
    expect(percentToBps('100')).toBe(10_000)
    expect(percentToBps('100.01')).toBeUndefined()
    expect(percentToBps('')).toBeUndefined()
  })
})

describe('Fair form', () => {
  const valid = { name: ' Book Fair ', location: '', billBooks: 'A, B ,, A', startDate: '2026-12-01', endDate: '2026-12-05', defaultDiscount: '10' }

  it('trims, splits bill books and converts the discount', () => {
    expect(fairFormSchema.parse(valid)).toEqual({
      name: 'Book Fair', location: '', billBooks: ['A', 'B'], startDate: '2026-12-01', endDate: '2026-12-05', defaultDiscountBps: 1000,
    })
    expect(fairFormSchema.parse({ ...valid, billBooks: ' ' }).billBooks).toEqual(['A'])
  })

  it('explains what is wrong, field by field', () => {
    expect(errors(fairFormSchema.safeParse({ ...valid, name: ' ', endDate: '2026-11-30', defaultDiscount: '120' }))).toEqual({
      name: 'Enter a fair name',
      endDate: 'The end date cannot be before the start date',
      defaultDiscount: 'Enter a percentage from 0 to 100',
    })
    expect(errors(fairFormSchema.safeParse({ ...valid, startDate: '2026-02-30' }))).toEqual({ startDate: 'Enter a valid date' })
  })
})

describe('Partner and book forms', () => {
  it('validates a partner', () => {
    expect(partnerFormSchema.parse({ name: 'Asha', partnerType: 'creator', share: '45', contact: ' 98 ', notes: '', active: true }))
      .toEqual({ member: false, shareBasis: 'mrp', name: 'Asha', partnerType: 'creator', defaultStoreShareBps: 4500, contact: '98', notes: '', active: true })
    expect(errors(partnerFormSchema.safeParse({ name: '', partnerType: 'creator', share: 'x', contact: '', notes: '', active: true })))
      .toEqual({ name: 'Enter a name', share: 'Enter a percentage from 0 to 100' })
  })

  it('needs a book title and its creator', () => {
    expect(errors(bookFormSchema.safeParse({ title: ' ', creatorPartnerId: '', isbn: '', edition: '', active: true })))
      .toEqual({ title: 'Enter a book title', creatorPartnerId: 'Choose the creator' })
  })

  it('reads the Active select as a boolean whether it holds a string or a boolean', () => {
    const book = { title: 'Moon', creatorPartnerId: 'c1', isbn: '', edition: '' }
    expect(bookFormSchema.parse({ ...book, active: 'true' }).active).toBe(true)
    expect(bookFormSchema.parse({ ...book, active: 'false' }).active).toBe(false)
    expect(bookFormSchema.parse({ ...book, active: true }).active).toBe(true)
    const partner = { name: 'Asha', partnerType: 'creator', share: '50', contact: '', notes: '' }
    expect(partnerFormSchema.parse({ ...partner, active: 'true' }).active).toBe(true)
    expect(partnerFormSchema.parse({ ...partner, active: 'false' }).active).toBe(false)
  })
})

describe('Supply form', () => {
  const valid = { bookId: 'b', settlementPartnerId: 'p', mrp: '200', salePrice: '', effectiveDate: '2026-12-01' }

  it('leaves the sale price to the default when blank', () => {
    expect(supplyFormSchema.parse(valid)).toEqual({
      bookId: 'b', settlementPartnerId: 'p', mrpPaise: 20000, salePricePaise: undefined, effectiveDate: '2026-12-01',
    })
  })

  it('keeps the sale price at or below the MRP, with the same words as the service', () => {
    expect(errors(supplyFormSchema.safeParse({ ...valid, salePrice: '250' }))).toEqual({ salePrice: 'Sale price must be between zero and MRP' })
    expect(errors(supplyFormSchema.safeParse({ ...valid, bookId: '', settlementPartnerId: '', mrp: '' }))).toEqual({
      bookId: 'Choose a book', settlementPartnerId: 'Choose who supplied it', mrp: 'Enter the MRP in rupees',
    })
  })
})

describe('Money forms', () => {
  it('validates an expense, needing a partner and reason for partner charges', () => {
    const valid = { businessDate: '2026-12-01', category: 'stall', amount: '150', paymentMode: 'cash', chargeType: 'overhead', partnerId: '', reason: '', notes: '' }
    expect(expenseFormSchema.parse(valid)).toMatchObject({ amountPaise: 15000, partnerId: null })
    expect(errors(expenseFormSchema.safeParse({ ...valid, amount: '0', chargeType: 'partner' }))).toEqual({
      amount: 'Enter an amount greater than zero', partnerId: 'Choose the partner to charge', reason: 'Give a reason for the partner charge',
    })
  })

  it('validates a settlement', () => {
    expect(settlementFormSchema.parse({ partnerId: 'p', direction: 'paid-to-partner', amount: '10', paymentMode: 'online', reference: ' UPI ', businessDate: '2026-12-01' }))
      .toEqual({ partnerId: 'p', direction: 'paid-to-partner', amountPaise: 1000, paymentMode: 'online', reference: 'UPI', businessDate: '2026-12-01' })
    expect(errors(settlementFormSchema.safeParse({ partnerId: '', direction: 'paid-to-partner', amount: '', paymentMode: 'cash', reference: '', businessDate: '2026-12-01' })))
      .toEqual({ partnerId: 'Choose a partner', amount: 'Enter an amount greater than zero' })
  })

  it('validates the daily cash check, allowing zero cash', () => {
    expect(cashCheckFormSchema.parse({ businessDate: '2026-12-01', openingFloat: '0', physicalCash: '180' }))
      .toEqual({ businessDate: '2026-12-01', openingFloatPaise: 0, physicalClosingCashPaise: 18000 })
    expect(errors(cashCheckFormSchema.safeParse({ businessDate: '2026-12-01', openingFloat: '-1', physicalCash: '-5' })))
      .toEqual({ openingFloat: 'Enter an amount in rupees (0 or more)', physicalCash: 'Enter an amount in rupees (0 or more)' })
    // A blank opening float means no float, as before; the counted cash must always be entered.
    expect(cashCheckFormSchema.parse({ businessDate: '2026-12-01', openingFloat: ' ', physicalCash: '180' }).openingFloatPaise).toBe(0)
    expect(errors(cashCheckFormSchema.safeParse({ businessDate: '2026-12-01', openingFloat: '', physicalCash: '' })))
      .toEqual({ physicalCash: 'Enter an amount in rupees (0 or more)' })
  })
})

describe('Settings form', () => {
  it('refuses blank fields instead of saving them as zero', () => {
    const valid = { shopName: 'Shop', discount: '10', share: '50', reminderDays: '1', lowStock: '2' }
    expect(settingsFormSchema.parse(valid)).toEqual({ shopName: 'Shop', defaultDiscountBps: 1000, defaultStoreShareBps: 5000, backupReminderDays: 1, lowStockThreshold: 2 })
    expect(errors(settingsFormSchema.safeParse({ ...valid, lowStock: '', reminderDays: '0' }))).toEqual({
      lowStock: 'Enter a whole number from 0 to 1000', reminderDays: 'Enter a whole number of days from 1 to 30',
    })
  })
})
