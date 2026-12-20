import type { BillReview } from '../types/domain'

export type ReviewKind = NonNullable<BillReview['kind']>

export const REVIEW_TEXT: Record<ReviewKind, { badge: string; heading: string; done: string; doneTitle: string }> = {
  review: { badge: 'Review', heading: 'Flagged for review', done: 'Mark reviewed', doneTitle: 'reviewed' },
  pending: { badge: 'Pending', heading: 'Pending, customer coming back', done: 'Mark complete', doneTitle: 'complete' },
}

