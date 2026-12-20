import { useId, useState } from 'react'
import { OTHER_VOID_REASON as OTHER, VOID_REASON_PRESETS as PRESETS, voidReason } from '../domain/voidReason'
import { Dialog } from './Dialog'
import { Button } from './ui/button'
import { Input } from './ui/input'

interface VoidBillDialogProps { billLabel: string; busy?: boolean; onConfirm: (reason: string) => void; onCancel: () => void }

export default function VoidBillDialog({ billLabel, busy = false, onConfirm, onCancel }: VoidBillDialogProps) {
  const [preset, setPreset] = useState('')
  const [details, setDetails] = useState('')
  const name = useId()
  const reason = voidReason(preset, details)
  return <Dialog title={`Void bill ${billLabel}`} onClose={onCancel}
    description="Stock and partner earnings go back to the bill’s fair and date. This cannot be undone."
    footer={<>
      <Button variant="outline" onClick={onCancel}>Cancel</Button>
      <Button variant="destructive" disabled={!reason || busy} onClick={() => onConfirm(reason)}>Void bill</Button>
    </>}>
    <fieldset className="void-reasons grid gap-1">
      <legend className="mb-2 text-sm font-medium">Reason</legend>
      {[...PRESETS, OTHER].map((option) => <label key={option} className="radio-row flex h-10 cursor-pointer items-center gap-3 rounded-md px-2 text-sm hover:bg-accent">
        <input type="radio" className="size-4 accent-[var(--primary)]" autoFocus={option === PRESETS[0]} name={`${name}-reason`} value={option} checked={preset === option} onChange={() => setPreset(option)} />
        {option === OTHER ? 'Other reason' : option}
      </label>)}
    </fieldset>
    <label className="grid gap-2 text-sm font-medium">{preset === OTHER ? 'Details (required)' : 'Details (optional)'}<Input value={details} onChange={(event) => setDetails(event.target.value)} /></label>
  </Dialog>
}
