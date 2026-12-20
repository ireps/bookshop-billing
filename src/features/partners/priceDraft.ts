import { supplyPriceAtDate } from '../../domain/pricing'
import { todayLocal } from '../../domain/dates'
import { supplyFormSchema } from '../../forms/schemas'
import type { Supply } from './usePartnersData'

export const money = (paise: number) => `₹${(paise / 100).toFixed(2)}`

export interface SupplyDraft {
  bookId: string; settlementPartnerId: string; mrp: string; salePrice: string
  effectiveDate: string; active: boolean; lowStockThreshold: string; correctionReason: string
}

export function draftFor(supply: Supply): SupplyDraft {
  const today = todayLocal()
  const prices = supplyPriceAtDate(supply, today)
  return {
    bookId: supply.bookId,
    settlementPartnerId: supply.settlementPartnerId,
    mrp: (prices.mrpPaise / 100).toFixed(2),
    salePrice: (prices.salePricePaise / 100).toFixed(2),
    effectiveDate: today,
    active: supply.active,
    lowStockThreshold: supply.lowStockThreshold === undefined ? '' : String(supply.lowStockThreshold),
    correctionReason: '',
  }
}

/** The first validation message for each price field, or nothing when the price can be saved. */
export function priceErrors(values: { settlementPartnerId: string; mrp: string; salePrice: string; effectiveDate: string }) {
  const parsed = supplyFormSchema.safeParse({ bookId: 'book', ...values })
  if (parsed.success) return { values: parsed.data, errors: {} as Record<string, string> }
  const errors: Record<string, string> = {}
  for (const issue of parsed.error.issues) {
    const key = String(issue.path[0] ?? 'mrp')
    errors[key] ??= issue.message
  }
  return { values: undefined, errors }
}
