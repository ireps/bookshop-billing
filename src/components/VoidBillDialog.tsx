import { useId, useState } from 'react'
import { OTHER_VOID_REASON as OTHER, VOID_REASON_PRESETS as PRESETS, voidReason } from '../domain/voidReason'

interface VoidBillDialogProps { billLabel: string; busy?: boolean; onConfirm: (reason: string) => void; onCancel: () => void }

export default function VoidBillDialog({ billLabel, busy = false, onConfirm, onCancel }: VoidBillDialogProps) {
  const [preset, setPreset] = useState('')
  const [details, setDetails] = useState('')
  const titleId = useId()
  const reason = voidReason(preset, details)
  return <div className="dialog-backdrop" onKeyDown={(event) => { if (event.key === 'Escape') onCancel() }}>
    <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <h2 id={titleId}>Void bill {billLabel}</h2>
      <p>Stock and partner earnings go back to the bill’s fair and date. This cannot be undone.</p>
      <fieldset className="void-reasons">
        <legend>Reason</legend>
        {[...PRESETS, OTHER].map((option) => <label key={option} className="radio-row">
          <input type="radio" autoFocus={option === PRESETS[0]} name={`${titleId}-reason`} value={option} checked={preset === option} onChange={() => setPreset(option)} />
          {option === OTHER ? 'Other reason' : option}
        </label>)}
      </fieldset>
      <label>{preset === OTHER ? 'Details (required)' : 'Details (optional)'}<input value={details} onChange={(event) => setDetails(event.target.value)} /></label>
      <div className="dialog-actions">
        <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
        <button type="button" className="primary danger" disabled={!reason || busy} onClick={() => onConfirm(reason)}>Void bill</button>
      </div>
    </div>
  </div>
}
