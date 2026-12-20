import { useState } from 'react'
import { Dialog } from './Dialog'
import { Button } from './ui/button'
import { Input } from './ui/input'

/** Records that the customer paid less than a saved bill's total; the difference is the store's loss. */
export function ShortPaymentDialog({ billLabel, busy = false, onConfirm, onCancel }: { billLabel: string; busy?: boolean; onConfirm: (paise: number, reason: string) => void; onCancel: () => void }) {
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const paise = Math.round(Number(amount) * 100)
  const valid = amount.trim() !== '' && Number.isSafeInteger(paise) && paise > 0 && reason.trim() !== ''
  return <Dialog title={`Record short payment on bill ${billLabel}`} onClose={onCancel}
    description="The bill’s payment is reduced by this amount (cash first), so the cash check expects only what was received. Partners are still paid in full: the shortfall is the store’s loss."
    footer={<>
      <Button variant="outline" onClick={onCancel}>Cancel</Button>
      <Button disabled={busy || !valid} onClick={() => onConfirm(paise, reason)}>Record short payment</Button>
    </>}>
    <label className="grid gap-2 text-sm font-medium">Amount short (₹)
      <Input autoFocus type="number" min="0" step="0.01" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
    </label>
    <label className="grid gap-2 text-sm font-medium">Reason
      <Input value={reason} placeholder="e.g. Miscounted the change" onChange={(event) => setReason(event.target.value)} />
    </label>
  </Dialog>
}
