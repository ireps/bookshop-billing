import { z } from 'zod'

/**
 * Zod schemas for the app's forms. Each takes the strings the inputs hold and gives the values the services expect
 * (paise, basis points, trimmed text), with one plain message per field. Use with React Hook Form:
 *   useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({ resolver: zodResolver(schema), defaultValues })
 */

// "12", "12.5", "12." and ".5" (number inputs can give any of these); not "." alone.
const MONEY = /^(\d+\.?\d{0,2}|\.\d{1,2})$/

/** "12.5" → 1250 paise; undefined for blank, negative, text or more than two decimals. */
export function rupeesToPaise(value: string): number | undefined {
  const text = value.trim()
  if (!MONEY.test(text)) return undefined
  const [whole, fraction = ''] = text.split('.')
  const paise = Number(whole || '0') * 100 + Number(fraction.padEnd(2, '0'))
  return Number.isSafeInteger(paise) ? paise : undefined
}

/** "12.5" → 1250 basis points; undefined unless 0 to 100 with at most two decimals. */
export function percentToBps(value: string): number | undefined {
  const bps = rupeesToPaise(value)
  return bps !== undefined && bps <= 10_000 ? bps : undefined
}

function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

const text = z.string().transform((value) => value.trim())
const required = (message: string) => z.string().trim().min(1, message)
const date = z.string().refine(isIsoDate, 'Enter a valid date')

const PERCENT_MESSAGE = 'Enter a percentage from 0 to 100'
const percent = z.string().refine((value) => percentToBps(value) !== undefined, PERCENT_MESSAGE).transform((value) => percentToBps(value)!)
const positiveRupees = z.string()
  .refine((value) => (rupeesToPaise(value) ?? 0) > 0, 'Enter an amount greater than zero')
  .transform((value) => rupeesToPaise(value)!)
const rupeesOrBlank = z.string()
  .transform((value) => value.trim() === '' ? '0' : value)
  .refine((value) => rupeesToPaise(value) !== undefined, 'Enter an amount in rupees (0 or more)')
  .transform((value) => rupeesToPaise(value)!)
const rupeesOrZero = z.string()
  .refine((value) => rupeesToPaise(value) !== undefined, 'Enter an amount in rupees (0 or more)')
  .transform((value) => rupeesToPaise(value)!)
const wholeNumber = (min: number, max: number, message: string) => z.string()
  .refine((value) => /^\d+$/.test(value.trim()) && Number(value) >= min && Number(value) <= max, message)
  .transform((value) => Number(value))

export const fairFormSchema = z.object({
  name: required('Enter a fair name'),
  location: text,
  billBooks: z.string().transform((value) => {
    const books = [...new Set(value.split(',').map((book) => book.trim()).filter(Boolean))]
    return books.length ? books : ['A']
  }),
  startDate: date,
  endDate: date,
  defaultDiscount: percent,
})
  .refine((fair) => !isIsoDate(fair.startDate) || !isIsoDate(fair.endDate) || fair.endDate >= fair.startDate, {
    path: ['endDate'], message: 'The end date cannot be before the start date',
  })
  .transform(({ defaultDiscount, ...fair }) => ({ ...fair, defaultDiscountBps: defaultDiscount }))

/** The Active select holds 'true' or 'false'; a boolean is accepted too. */
const activeFlag = z.union([z.boolean(), z.enum(['true', 'false'])]).transform((value) => value === true || value === 'true')

export const partnerFormSchema = z.object({
  name: required('Enter a name'),
  partnerType: z.enum(['creator', 'publisher', 'mixed']),
  share: percent,
  contact: text,
  notes: text,
  active: activeFlag,
  member: z.boolean().optional().transform((value) => value ?? false),
  shareBasis: z.enum(['mrp', 'sale']).optional().transform((value) => value ?? 'mrp'),
}).transform(({ share, ...partner }) => ({ ...partner, defaultStoreShareBps: share }))

export const bookFormSchema = z.object({
  title: required('Enter a book title'),
  creatorPartnerId: z.string().min(1, 'Choose the creator'),
  isbn: text,
  edition: text,
  active: activeFlag,
  /** '' means the artist's colour. */
  tileColor: z.string().default(''),
})

export const supplyFormSchema = z.object({
  bookId: z.string().min(1, 'Choose a book'),
  settlementPartnerId: z.string().min(1, 'Choose who supplied it'),
  mrp: z.string().refine((value) => rupeesToPaise(value) !== undefined, 'Enter the MRP in rupees'),
  /** Blank means the default sale price (worked out by the service). */
  salePrice: z.string().refine((value) => value.trim() === '' || rupeesToPaise(value) !== undefined, 'Enter the sale price in rupees'),
  effectiveDate: date,
})
  .refine((supply) => {
    const mrp = rupeesToPaise(supply.mrp)
    const sale = rupeesToPaise(supply.salePrice)
    return mrp === undefined || sale === undefined || sale <= mrp
  }, { path: ['salePrice'], message: 'Sale price must be between zero and MRP' })
  .transform(({ mrp, salePrice, ...supply }) => ({
    bookId: supply.bookId,
    settlementPartnerId: supply.settlementPartnerId,
    mrpPaise: rupeesToPaise(mrp)!,
    salePricePaise: salePrice.trim() === '' ? undefined : rupeesToPaise(salePrice),
    effectiveDate: supply.effectiveDate,
  }))

export const expenseFormSchema = z.object({
  businessDate: date,
  category: required('Enter a category'),
  amount: positiveRupees,
  paymentMode: z.enum(['cash', 'online']),
  /** The member who paid from their own money; empty means the shop paid. */
  paidByPartnerId: z.string().optional().transform((value) => value ?? ''),
  chargeType: z.enum(['overhead', 'partner']),
  partnerId: z.string(),
  reason: text,
  notes: text,
})
  .superRefine((expense, context) => {
    if (expense.chargeType !== 'partner') return
    if (!expense.partnerId) context.addIssue({ code: 'custom', path: ['partnerId'], message: 'Choose the partner to charge' })
    if (!expense.reason) context.addIssue({ code: 'custom', path: ['reason'], message: 'Give a reason for the partner charge' })
  })
  .transform(({ amount, partnerId, ...expense }) => ({ ...expense, amountPaise: amount, partnerId: expense.chargeType === 'partner' ? partnerId : null }))

export const settlementFormSchema = z.object({
  partnerId: z.string().min(1, 'Choose a partner'),
  direction: z.enum(['paid-to-partner', 'received-from-partner']),
  amount: positiveRupees,
  paymentMode: z.enum(['cash', 'online']),
  reference: text,
  businessDate: date,
}).transform(({ amount, ...settlement }) => ({ ...settlement, amountPaise: amount }))

export const cashCheckFormSchema = z.object({
  businessDate: date,
  openingFloat: rupeesOrBlank,
  physicalCash: rupeesOrZero,
  /** Optional: what the PhonePe app shows received that day; blank means not checked. */
  onlineReceived: z.string().optional()
    .refine((value) => !value?.trim() || rupeesToPaise(value) !== undefined, 'Enter an amount in rupees (0 or more)')
    .transform((value) => value?.trim() ? rupeesToPaise(value)! : undefined),
}).transform(({ openingFloat, physicalCash, businessDate, onlineReceived }) => ({ businessDate, openingFloatPaise: openingFloat, physicalClosingCashPaise: physicalCash, countedOnlinePaise: onlineReceived }))

export const settingsFormSchema = z.object({
  shopName: required('Enter a shop name'),
  discount: percent,
  share: percent,
  reminderDays: wholeNumber(1, 30, 'Enter a whole number of days from 1 to 30'),
  lowStock: wholeNumber(0, 1000, 'Enter a whole number from 0 to 1000'),
}).transform((settings) => ({
  shopName: settings.shopName,
  defaultDiscountBps: settings.discount,
  defaultStoreShareBps: settings.share,
  backupReminderDays: settings.reminderDays,
  lowStockThreshold: settings.lowStock,
}))

export type FormInput<T extends z.ZodType> = z.input<T>
export type FormOutput<T extends z.ZodType> = z.output<T>
