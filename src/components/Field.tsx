import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react'

interface FieldProps {
  label: ReactNode
  /** The field's error from React Hook Form (errors.name?.message). */
  error?: string
  /** The input, select or textarea; it gets aria-invalid and aria-describedby when there is an error. */
  children: ReactElement<Record<string, unknown>>
  className?: string
}

/**
 * A labelled form control with its error shown underneath. The error sits outside the <label>, so the label's text
 * (and getByLabelText in tests) stays the same, and aria-invalid lets focusFirstInvalid and screen readers find it.
 */
export default function Field({ label, error, children, className }: FieldProps) {
  const errorId = useId()
  const control = isValidElement(children)
    ? cloneElement(children, error ? { 'aria-invalid': true, 'aria-describedby': errorId } : {})
    : children
  return <div className={['field', className].filter(Boolean).join(' ')}>
    <label>{label}{control}</label>
    {error && <small id={errorId} className="field-error">{error}</small>}
  </div>
}
