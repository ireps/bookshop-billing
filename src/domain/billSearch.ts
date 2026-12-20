import type { BillReview, EntityEnvelope } from '../types/domain'

type Bill = Extract<EntityEnvelope, { type: 'SalesBill' }>
export interface BillFilter { fairId?: string; date?: string; number?: string; flagged?: boolean; shortOnly?: boolean }

export const reviewKind = (review: BillReview) => review.kind ?? 'review'

/** Bills matching every filter given, newest first. The number matches from the start ("11" finds 11 and 110). */
export function filterBills(bills: Bill[], filter: BillFilter): Bill[] {
  const number = filter.number?.trim() ?? ''
  return bills
    .filter((bill) => (!filter.fairId || bill.fairId === filter.fairId)
      && (!filter.date || bill.businessDate === filter.date)
      && (!number || bill.billNumber.startsWith(number))
      && (!filter.flagged || bill.review !== undefined)
      && (!filter.shortOnly || (bill.status === 'posted' && (bill.shortPaidPaise ?? 0) > 0)))
    .sort((left, right) => right.enteredAt.localeCompare(left.enteredAt))
}
