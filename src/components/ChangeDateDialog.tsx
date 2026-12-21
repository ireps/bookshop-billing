import { useState } from 'react'
import { Dialog } from './Dialog'
import { Button } from './ui/button'
import { Input } from './ui/input'

/** Moves the chosen bills to one business date, with a reason. */
export function ChangeDateDialog({ count, busy = false, onConfirm, onCancel }: { count: number; busy?: boolean; onConfirm: (date: string, reason: string) => void; onCancel: () => void }) {
  const [date, setDate] = useState('')
  const [reason, setReason] = useState('')
  return <Dialog title={`Change the date of ${count} ${count === 1 ? 'bill' : 'bills'}`} onClose={onCancel}
    description="Each bill moves with its stock and partner earnings. Void bills, bills of closed fairs and bills with an earlier return are left as they are. Saved cash checks for these days are worked out again."
    footer={<>
      <Button variant="outline" onClick={onCancel}>Cancel</Button>
      <Button disabled={busy || !date || !reason.trim()} onClick={() => onConfirm(date, reason)}>Change date</Button>
    </>}>
    <label className="grid gap-2 text-sm font-medium">New date
      <Input autoFocus type="date" value={date} onChange={(event) => setDate(event.target.value)} />
    </label>
    <label className="grid gap-2 text-sm font-medium">Reason
      <Input value={reason} placeholder="e.g. iPad date was wrong" onChange={(event) => setReason(event.target.value)} />
    </label>
  </Dialog>
}
