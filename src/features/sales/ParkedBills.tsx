import { useState } from 'react'
import { Dialog } from '../../components/Dialog'
import RowMenu, { MenuItem } from '../../components/RowMenu'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { Card, CardDescription, CardHeader, CardTitle } from '../../components/ui/card'
import type { ParkedBill } from './types'

const label = (parked: ParkedBill) => `${parked.billBookCode} · ${parked.billNumber}`
const books = (parked: ParkedBill) => parked.draft.lines.reduce((sum, line) => sum + line.quantity, 0) + parked.draft.packs.reduce((sum, pack) => sum + pack.quantity, 0)

interface Props {
  parked: ParkedBill[]
  onResume: (parked: ParkedBill) => void
  onDiscard: (parked: ParkedBill) => void
  /** True while the bill being made has books in it: resuming would throw them away. */
  resumeBlocked: boolean
  /** The parked bill open in the till now, if any. */
  openId?: string
}

/** Bills whose numbers are kept aside until the missing details come in. */
export default function ParkedBills({ parked, onResume, onDiscard, resumeBlocked, openId }: Props) {
  if (parked.length === 0) return null
  return <Card>
    <CardHeader><div className="grid gap-1"><CardTitle>Parked bills</CardTitle><CardDescription>Their numbers are kept. Nothing is sold until you resume and save them.</CardDescription></div></CardHeader>
    <ul className="grid divide-y">{parked.map((item) => {
      const count = books(item)
      return <li key={item.id} className="flex items-center gap-3 py-2">
        <div className="grid min-w-0 flex-1 gap-0.5">
          <strong className="font-medium">{label(item)}</strong>
          <span className="text-sm text-muted-foreground">{[item.businessDate, count ? `${count} ${count === 1 ? 'book' : 'books'}` : 'no books yet', item.note].filter(Boolean).join(' · ')}</span>
        </div>
        {openId === item.id ? <span className="text-sm text-muted-foreground">Open in the bill</span>
          : <Button variant="outline" aria-label={`Resume bill ${label(item)}`} disabled={resumeBlocked} title={resumeBlocked ? 'Save, park or clear the bill you are making first' : undefined} onClick={() => onResume(item)}>Resume</Button>}
        <RowMenu label={`parked bill ${label(item)}`}><MenuItem destructive onClick={() => onDiscard(item)}>Discard</MenuItem></RowMenu>
      </li>
    })}</ul>
  </Card>
}

/** Asks what is missing before parking; the note is optional. */
export function ParkDialog({ billLabel, busy, onConfirm, onCancel }: { billLabel: string; busy: boolean; onConfirm: (note: string) => void; onCancel: () => void }) {
  const [note, setNote] = useState('')
  return <Dialog title={`Park bill ${billLabel}`} onClose={onCancel}
    description="The number is kept for this bill and the next bill gets the one after. Nothing is sold until you resume and save it."
    footer={<>
      <Button variant="outline" onClick={onCancel}>Cancel</Button>
      <Button disabled={busy} onClick={() => onConfirm(note)}>Park bill</Button>
    </>}>
    <label className="grid gap-2 text-sm font-medium">What’s missing (optional)
      <Input autoFocus value={note} placeholder="e.g. Customer’s phone number" onChange={(event) => setNote(event.target.value)} />
    </label>
  </Dialog>
}

/** Discarding needs a reason; the number stays used, as a gap in the bill book. */
export function DiscardParkedDialog({ billLabel, busy, onConfirm, onCancel }: { billLabel: string; busy: boolean; onConfirm: (reason: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState('')
  return <Dialog title={`Discard parked bill ${billLabel}`} onClose={onCancel}
    description="The bill is removed. Its number is not reused, so the bill book will show a gap there."
    footer={<>
      <Button variant="outline" onClick={onCancel}>Cancel</Button>
      <Button variant="destructive" disabled={busy || !reason.trim()} onClick={() => onConfirm(reason)}>Discard bill</Button>
    </>}>
    <label className="grid gap-2 text-sm font-medium">Reason
      <Input autoFocus value={reason} placeholder="e.g. Customer didn’t come back" onChange={(event) => setReason(event.target.value)} />
    </label>
  </Dialog>
}
