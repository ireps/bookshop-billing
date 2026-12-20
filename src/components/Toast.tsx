import { useEffect } from 'react'
import { focusFirstInvalid } from './focusFirstInvalid'

interface ToastProps {
  message: string
  error: string
  onDismissMessage: () => void
  onDismissError: () => void
}

const SUCCESS_MS = 5000

/** Success and error messages pinned to the bottom of the screen, where they can be seen on a long page. */
export default function Toast({ message, error, onDismissMessage, onDismissError }: ToastProps) {
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(onDismissMessage, SUCCESS_MS)
    return () => clearTimeout(timer)
  }, [message, onDismissMessage])

  useEffect(() => {
    // Only look near the control that raised the error, so it never jumps to an unrelated form on the page.
    const scope = error ? document.activeElement?.closest('form, section, [role="dialog"]') : null
    if (scope) focusFirstInvalid(scope)
  }, [error])

  const toast = 'toast flex items-start gap-3 rounded-lg border bg-card px-4 py-3 text-sm shadow-lg'
  return <div className="toast-region pointer-events-none fixed inset-x-4 bottom-20 z-[60] grid justify-items-end gap-2 sm:inset-x-auto sm:right-6 side:bottom-6 sm:w-96">
    {error && <div className={`${toast} toast-error pointer-events-auto w-full border-destructive/30`} role="alert">
      <span className="flex-1 text-destructive">{error}</span>
      <button type="button" className="cursor-pointer text-muted-foreground hover:text-foreground" onClick={onDismissError}>Dismiss</button>
    </div>}
    {message && <div className={`${toast} toast-success pointer-events-auto w-full`} role="status">
      <span className="flex-1">{message}</span>
      <button type="button" className="cursor-pointer text-muted-foreground hover:text-foreground" onClick={onDismissMessage}>Dismiss</button>
    </div>}
  </div>
}
