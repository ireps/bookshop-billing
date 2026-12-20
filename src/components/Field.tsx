import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react'
import { cn } from '../lib/utils'
import { inputClass } from './ui/input'
import { labelClass } from './ui/label'

interface FieldProps {
  label: ReactNode
  /** The field's error from React Hook Form (errors.name?.message). */
  error?: string
  /** A short help line under the field. */
  hint?: ReactNode
  /** The input, select or textarea. It gets the shadcn input style, and aria-invalid and aria-describedby when there is an error. */
  children: ReactElement<Record<string, unknown>>
  className?: string
}

const CONTROL_CLASS: Record<string, string> = {
  input: inputClass,
  textarea: cn(inputClass, 'h-auto min-h-20 py-2'),
  select: cn(inputClass, 'appearance-none bg-[length:16px] bg-[right_0.75rem_center] bg-no-repeat pr-9 select-chevron'),
}

/**
 * The one form-field pattern: label above, control, then help or error underneath. The error sits outside the
 * <label>, so the label's text (and getByLabelText in tests) stays the same, and aria-invalid lets focusFirstInvalid
 * and screen readers find it. Plain <input>, <select> and <textarea> children get the shadcn look automatically.
 */
export default function Field({ label, error, hint, children, className }: FieldProps) {
  const errorId = useId()
  let control: ReactNode = children
  if (isValidElement(children)) {
    const props = children.props as { className?: string; type?: string }
    const base = typeof children.type === 'string' && props.type !== 'checkbox' && props.type !== 'radio' ? CONTROL_CLASS[children.type] : undefined
    control = cloneElement(children, {
      ...(base ? { className: cn(base, props.className) } : {}),
      ...(error ? { 'aria-invalid': true, 'aria-describedby': errorId } : {}),
    })
  }
  return <div className={cn('field grid content-start gap-2', className)}>
    <label className={cn(labelClass, 'grid gap-2')}>{label}{control}</label>
    {hint && !error && <p className="text-sm text-muted-foreground">{hint}</p>}
    {error && <p id={errorId} className="field-error text-sm text-destructive">{error}</p>}
  </div>
}

/** Fields in two columns on iPad and one on phones. Give a child className="sm:col-span-2" to span both. */
export function FormGrid({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('grid gap-4 sm:grid-cols-2', className)}>{children}</div>
}
