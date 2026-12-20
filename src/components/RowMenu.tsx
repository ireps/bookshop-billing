import { useEffect, useRef, useState, type ReactNode } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { Button } from './ui/button'

/**
 * The ⋯ menu for a row's less common actions (Void, Delete, Mark inactive). It opens on a normal tap. Its items stay
 * mounted while closed (hidden), so a dialog opened from an item stays open after the menu closes.
 */
export default function RowMenu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: Event) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])
  return <div ref={root} className="row-menu relative inline-block" onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false) }}>
    <Button variant="ghost" size="icon-sm" aria-label={`More actions for ${label}`} aria-expanded={open} onClick={() => setOpen(!open)}><MoreHorizontal /></Button>
    <div hidden={!open} onClickCapture={() => setOpen(false)}
      className="absolute right-0 z-40 mt-1 grid min-w-44 gap-0.5 rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
      {children}
    </div>
  </div>
}

/** A row-menu item: full-width, left-aligned. */
export function MenuItem({ children, destructive = false, onClick, disabled, ...rest }: { children: ReactNode; destructive?: boolean; onClick: () => void; disabled?: boolean; 'aria-label'?: string }) {
  return <button type="button" disabled={disabled} onClick={onClick} aria-label={rest['aria-label']}
    className={`flex h-10 w-full cursor-pointer items-center rounded-sm px-2 text-left text-sm hover:bg-accent disabled:opacity-50 ${destructive ? 'text-destructive' : ''}`}>{children}</button>
}
