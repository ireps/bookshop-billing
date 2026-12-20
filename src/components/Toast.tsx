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

  return <div className="toast-region">
    {error && <div className="toast toast-error" role="alert"><span>{error}</span><button type="button" onClick={onDismissError}>Dismiss</button></div>}
    {message && <div className="toast toast-success" role="status"><span>{message}</span><button type="button" onClick={onDismissMessage}>Dismiss</button></div>}
  </div>
}
