import { useId, useState } from 'react'
import type { BillReview } from '../types/domain'
import { Dialog } from './Dialog'
import { Button } from './ui/button'
import { Input } from './ui/input'

export type ReviewKind = NonNullable<BillReview['kind']>

export const REVIEW_TEXT: Record<ReviewKind, { badge: string; heading: string; done: string; doneTitle: string }> = {
  review: { badge: 'Review', heading: 'Flagged for review', done: 'Mark reviewed', doneTitle: 'reviewed' },
  pending: { badge: 'Pending', heading: 'Pending, customer coming back', done: 'Mark complete', doneTitle: 'complete' },
}

interface Props { billLabel: string; busy?: boolean; onCancel: () => void }

/** Flags a saved bill as needing review or as pending (customer coming back), with an optional note. */
export function FlagBillDialog({ billLabel, busy = false, onConfirm, onCancel, initialNote = '', initialKind = 'review' }:
  Props & { onConfirm: (note: string, kind: ReviewKind) => void; initialNote?: string; initialKind?: ReviewKind }) {
  const [note, setNote] = useState(initialNote)
  const [kind, setKind] = useState<ReviewKind>(initialKind)
  const name = useId()
  return <Dialog title={`Flag bill ${billLabel}`} onClose={onCancel}
    description="The bill stays as it is: money and stock don’t change. It shows in Bills and on Home until it’s cleared."
    footer={<>
      <Button variant="outline" onClick={onCancel}>Cancel</Button>
      <Button disabled={busy} onClick={() => onConfirm(note, kind)}>{kind === 'pending' ? 'Mark pending' : 'Flag bill'}</Button>
    </>}>
    <fieldset className="grid gap-1">
      <legend className="mb-2 text-sm font-medium">Why</legend>
      {(['review', 'pending'] as const).map((option) => <label key={option} className="flex h-11 cursor-pointer items-center gap-3 rounded-md px-2 text-sm hover:bg-accent">
        <input type="radio" className="size-4 accent-[var(--primary)]" name={`${name}-kind`} checked={kind === option} onChange={() => setKind(option)} />
        {option === 'review' ? 'Needs review' : REVIEW_TEXT.pending.heading}
      </label>)}
    </fieldset>
    <label className="grid gap-2 text-sm font-medium">{kind === 'pending' ? 'What’s left to do (optional)' : 'What needs checking (optional)'}
      <Input autoFocus value={note} placeholder={kind === 'pending' ? 'e.g. Will pay the rest tomorrow' : 'e.g. Customer paid ₹50 short'} onChange={(event) => setNote(event.target.value)} />
    </label>
  </Dialog>
}

/** Clears a bill's flag, with an optional note on what was done. */
export function ReviewedDialog({ billLabel, busy = false, onConfirm, onCancel, kind }: Props & { onConfirm: (note: string) => void; kind: ReviewKind }) {
  const [note, setNote] = useState('')
  const text = REVIEW_TEXT[kind]
  return <Dialog title={`Mark bill ${billLabel} ${text.doneTitle}`} onClose={onCancel}
    footer={<>
      <Button variant="outline" onClick={onCancel}>Cancel</Button>
      <Button disabled={busy} onClick={() => onConfirm(note)}>{text.done}</Button>
    </>}>
    <label className="grid gap-2 text-sm font-medium">What was done (optional)
      <Input autoFocus value={note} placeholder={kind === 'pending' ? 'e.g. Customer paid and took the books' : 'e.g. Collected the ₹50'} onChange={(event) => setNote(event.target.value)} />
    </label>
  </Dialog>
}

export function ReviewBadge({ review }: { review: BillReview }) {
  return <span data-slot="badge" title={review.note || undefined}
    className="inline-flex items-center rounded-md border border-transparent bg-warning/15 px-2 py-0.5 text-xs font-medium text-warning">{REVIEW_TEXT[review.kind ?? 'review'].badge}</span>
}
