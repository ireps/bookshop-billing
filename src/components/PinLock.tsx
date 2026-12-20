import { useState } from 'react'
import { PIN_RESET_CONFIRMATION } from '../services/settings'

interface Props {
  verify: (pin: string) => Promise<boolean>
  onUnlock: () => void
  /** Removes a forgotten PIN; Settings then shows that it was reset. */
  onReset: (confirmation: string) => Promise<void>
}

export default function PinLock({ verify, onUnlock, onReset }: Props) {
  const [pin, setPin] = useState('')
  const [wrong, setWrong] = useState(false)
  const [checking, setChecking] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const [resetError, setResetError] = useState('')

  async function unlock() {
    if (checking) return
    setChecking(true)
    try {
      if (await verify(pin)) onUnlock()
      else { setWrong(true); setPin('') }
    } finally {
      setChecking(false)
    }
  }

  async function reset() {
    setResetError('')
    try {
      await onReset(confirmation)
      onUnlock()
    } catch (caught) {
      setResetError(caught instanceof Error ? caught.message : 'The PIN could not be reset')
    }
  }

  return <section className="panel pin-lock" aria-labelledby="pin-lock-title">
    <h2 id="pin-lock-title">Finance is locked</h2>
    <p>Enter the Finance PIN to see money, partner balances and reports.</p>
    <label>Finance PIN<input type="password" inputMode="numeric" autoComplete="off" autoFocus maxLength={6} value={pin}
      onChange={(event) => { setPin(event.target.value.replace(/\D/g, '')); setWrong(false) }}
      onKeyDown={(event) => { if (event.key === 'Enter') void unlock() }} /></label>
    <button className="primary" disabled={checking || pin.length < 4} onClick={() => void unlock()}>Unlock</button>
    {wrong && <p className="error" role="alert">Wrong PIN. Try again.</p>}
    <details className="pin-reset">
      <summary>Forgot the PIN?</summary>
      <p>Type {PIN_RESET_CONFIRMATION} to remove the PIN. Settings will show the date it was reset, so the owner can see it happened.</p>
      <label>Confirm reset<input value={confirmation} autoComplete="off" onChange={(event) => setConfirmation(event.target.value)} /></label>
      <button className="secondary" onClick={() => void reset()}>Remove the PIN</button>
      {resetError && <p className="error" role="alert">{resetError}</p>}
    </details>
  </section>
}
