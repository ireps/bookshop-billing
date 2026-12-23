import type { BillReview, EntityEnvelope } from '../types/domain'

type Bill = Extract<EntityEnvelope, { type: 'SalesBill' }>
export interface BillFilter { fairId?: string; date?: string; number?: string; flagged?: boolean; shortOnly?: boolean; creatorId?: string; bookId?: string }
/** What a bill's lines need for the creator and book filters. */
export interface BillLineRef { creatorPartnerId: string; bookId: string }

export const reviewKind = (review: BillReview) => review.kind ?? 'review'

/** Bills matching every filter given, newest first. The number matches from the start ("11" finds 11 and 110). */
export function filterBills(bills: Bill[], filter: BillFilter, linesByBill: Map<string, BillLineRef[]> = new Map()): Bill[] {
  const number = filter.number?.trim() ?? ''
  return bills
    .filter((bill) => (!filter.fairId || bill.fairId === filter.fairId)
      && (!filter.date || bill.businessDate === filter.date)
      && (!number || bill.billNumber.startsWith(number))
      && (!filter.flagged || bill.review !== undefined)
      && (!filter.shortOnly || (bill.status === 'posted' && (bill.shortPaidPaise ?? 0) > 0))
      && (!filter.creatorId && !filter.bookId || (linesByBill.get(bill.id) ?? []).some((line) => (!filter.creatorId || line.creatorPartnerId === filter.creatorId) && (!filter.bookId || line.bookId === filter.bookId))))
    .sort((left, right) => right.enteredAt.localeCompare(left.enteredAt))
}
