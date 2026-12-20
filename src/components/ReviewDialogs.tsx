import { useState } from 'react'
import { Dialog } from './Dialog'
import { Button } from './ui/button'
import { Input } from './ui/input'

interface Props { billLabel: string; busy?: boolean; onConfirm: (note: string) => void; onCancel: () => void }

/** Asks what needs checking on a bill. The note is optional. */
export function FlagBillDialog({ billLabel, busy = false, onConfirm, onCancel, initialNote = '' }: Props & { initialNote?: string }) {
  const [note, setNote] = useState(initialNote)
  return <Dialog title={`Flag bill ${billLabel} for review`} onClose={onCancel}
    description="The bill stays as it is. It shows as Review in Bills and on Home until someone marks it reviewed."
    footer={<>
      <Button variant="outline" onClick={onCancel}>Cancel</Button>
      <Button disabled={busy} onClick={() => onConfirm(note)}>Flag bill</Button>
    </>}>
    <label className="grid gap-2 text-sm font-medium">What needs checking (optional)
      <Input autoFocus value={note} placeholder="e.g. Customer paid ₹50 short" onChange={(event) => setNote(event.target.value)} />
    </label>
  </Dialog>
}

/** Clears a bill's review flag, with an optional note on what was done. */
export function ReviewedDialog({ billLabel, busy = false, onConfirm, onCancel }: Props) {
  const [note, setNote] = useState('')
  return <Dialog title={`Mark bill ${billLabel} reviewed`} onClose={onCancel}
    footer={<>
      <Button variant="outline" onClick={onCancel}>Cancel</Button>
      <Button disabled={busy} onClick={() => onConfirm(note)}>Mark reviewed</Button>
    </>}>
    <label className="grid gap-2 text-sm font-medium">What was done (optional)
      <Input autoFocus value={note} placeholder="e.g. Collected the ₹50" onChange={(event) => setNote(event.target.value)} />
    </label>
  </Dialog>
}
