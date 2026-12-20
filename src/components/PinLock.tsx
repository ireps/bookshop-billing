import { useState } from 'react'
import { PIN_RESET_CONFIRMATION } from '../services/settings'
import Field from './Field'
import { Alert } from './ui/alert'
import { Button } from './ui/button'
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from './ui/card'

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

  return <Card className="mx-auto w-full max-w-md" aria-labelledby="pin-lock-title">
    <CardHeader className="grid gap-1">
      <CardTitle id="pin-lock-title">Finance is locked</CardTitle>
      <CardDescription>Enter the Finance PIN to see money, partner balances and reports.</CardDescription>
    </CardHeader>
    <Field label="Finance PIN"><input type="password" inputMode="numeric" autoComplete="off" autoFocus maxLength={6} value={pin}
      className="text-center text-xl tracking-[0.3em]"
      onChange={(event) => { setPin(event.target.value.replace(/\D/g, '')); setWrong(false) }}
      onKeyDown={(event) => { if (event.key === 'Enter') void unlock() }} /></Field>
    {wrong && <Alert variant="destructive">Wrong PIN. Try again.</Alert>}
    <CardFooter><Button disabled={checking || pin.length < 4} onClick={() => void unlock()}>Unlock</Button></CardFooter>
    <details className="grid gap-3 border-t pt-4">
      <summary className="cursor-pointer text-sm font-medium text-primary">Forgot the PIN?</summary>
      <div className="mt-3 grid gap-3">
        <p className="text-sm text-muted-foreground">Type {PIN_RESET_CONFIRMATION} to remove the PIN. Settings will show the date it was reset, so the owner can see it happened.</p>
        <Field label="Confirm reset"><input value={confirmation} autoComplete="off" onChange={(event) => setConfirmation(event.target.value)} /></Field>
        {resetError && <Alert variant="destructive">{resetError}</Alert>}
        <div className="flex justify-end"><Button variant="outline" onClick={() => void reset()}>Remove the PIN</Button></div>
      </div>
    </details>
  </Card>
}
