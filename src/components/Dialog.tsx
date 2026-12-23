import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '../lib/utils'

interface DialogProps {
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  /** The buttons, Cancel first and the main action last. */
  footer?: ReactNode
  onClose: () => void
  className?: string
  /** A panel that slides in from the right, full height, with a Close button: for details looked at over a list. */
  side?: boolean
}

/**
 * A modal dialog in shadcn's style, rendered at the end of <body> so it stays open even if the button that opened it
 * is inside a menu that closes. Escape and a tap on the backdrop close it. (Not Radix: its scroll lock adds a <style>
 * tag, which the app's security policy blocks.)
 */
export function Dialog({ title, description, children, footer, onClose, className, side }: DialogProps) {
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    // An autoFocus child has already taken focus; otherwise focus the first control.
    if (!panel.current?.contains(document.activeElement)) panel.current?.querySelector<HTMLElement>('input, select, textarea, button')?.focus()
    return () => {
      // A Delete or Void item sits in a row menu that is hidden by now: give focus back to that menu's ⋯ button.
      const target = previous?.closest('[hidden]') ? previous.closest('.row-menu')?.querySelector<HTMLElement>('button') : previous
      target?.focus?.()
    }
  }, [])
  return createPortal(<div className={cn('dialog-backdrop fixed inset-0 z-50 bg-black/40', side ? 'flex justify-end' : 'grid place-items-center p-4')}
    onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}
    onKeyDown={(event) => {
      if (event.key === 'Escape') { event.stopPropagation(); onClose(); return }
      if (event.key === 'Tab') event.stopPropagation()
      if (event.key !== 'Tab' || !panel.current) return
      // Keep Tab inside the dialog (aria-modal).
      const controls = [...panel.current.querySelectorAll<HTMLElement>('input, select, textarea, button, a[href]')].filter((element) => !element.hasAttribute('disabled'))
      if (controls.length === 0) return
      const first = controls[0], last = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }}>
    <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={titleId}
      className={cn('dialog grid w-full gap-4 overflow-y-auto border bg-card shadow-lg',
        side ? 'side-sheet h-full max-w-2xl content-start bg-background p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:rounded-l-xl sm:p-6' : 'max-h-[90vh] max-w-lg rounded-xl p-6', className)}>
      <div className={cn('grid gap-1.5', side && 'sticky -top-4 z-10 -mx-4 -mt-4 grid-cols-[1fr_auto] items-start border-b bg-background/95 px-4 py-3 sm:-top-6 sm:-mx-6 sm:-mt-6 sm:px-6')}>
        <div className="grid gap-1.5">
          <h2 id={titleId} className="text-lg leading-tight font-semibold">{title}</h2>
          {description && <div className="text-sm text-muted-foreground">{description}</div>}
        </div>
        {side && <button type="button" onClick={onClose} aria-label="Close"
          className="grid size-11 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"><X aria-hidden className="size-5" /></button>}
      </div>
      {children}
      {footer && <div className="dialog-actions flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{footer}</div>}
    </div>
  </div>, document.body)
}

