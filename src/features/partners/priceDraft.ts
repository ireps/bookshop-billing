import { supplyPriceAtDate } from '../../domain/pricing'
import { todayLocal } from '../../domain/dates'
import { supplyFormSchema } from '../../forms/schemas'
import type { Supply } from './usePartnersData'

export const money = (paise: number) => `₹${(paise / 100).toFixed(2)}`

export interface SupplyDraft {
  bookId: string; settlementPartnerId: string; mrp: string; salePrice: string
  effectiveDate: string; active: boolean; lowStockThreshold: string; correctionReason: string
  /** Rupees per copy for the supplier; blank means their %. */
  fixed: string
  /** A backdated price also replaces the prices after its date (on unless the cashier turns it off). */
  replaceLater: boolean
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
    fixed: supply.partnerFixedPaise === undefined ? '' : (supply.partnerFixedPaise / 100).toFixed(2),
    replaceLater: true,
  }
}

/** The first validation message for each price field, or nothing when the price can be saved. */
/** The prices of a line that start after the given date (a backdated price can replace them). */
export function pricesAfter(supply: Supply | undefined, date: string) {
  if (!supply) return []
  const history = supply.priceHistory?.length ? supply.priceHistory : [{ effectiveDate: supply.effectiveDate, mrpPaise: supply.mrpPaise, salePricePaise: supply.salePricePaise ?? Math.floor(supply.mrpPaise * 0.9) }]
  return history.filter((price) => price.effectiveDate > date).sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate))
}

/** The checkbox label for replacing later prices. */
export function replaceLaterLabel(later: { effectiveDate: string; salePricePaise: number }[]) {
  return later.length === 1
    ? `Also replace the later price (${money(later[0].salePricePaise)} from ${later[0].effectiveDate})`
    : `Also replace the ${later.length} later prices (from ${later[0].effectiveDate})`
}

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
