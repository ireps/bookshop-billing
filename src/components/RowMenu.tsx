import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { Button } from './ui/button'

/**
 * The ⋯ menu for a row's less common actions (Void, Delete, Mark inactive). It opens on a normal tap. Its items stay
 * mounted while closed (hidden), so a dialog opened from an item stays open after the menu closes.
 * The list is fixed-positioned under the button, so a table's scroll container cannot clip it.
 */
export default function RowMenu({ label, children }: { label: string; children: ReactNode }) {
  const [position, setPosition] = useState<{ top: number; right: number } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const open = position !== null
  const items = () => [...(list.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
  const close = (refocus: boolean) => { setPosition(null); if (refocus) trigger.current?.focus() }
  const toggle = () => {
    if (open) { close(false); return }
    const rect = trigger.current!.getBoundingClientRect()
    setPosition({ top: rect.bottom + 4, right: window.innerWidth - rect.right })
  }
  useEffect(() => {
    if (!open) return
    items()[0]?.focus({ preventScroll: true })
    const outside = (event: Event) => { if (!root.current?.contains(event.target as Node)) close(false) }
    const away = () => close(false)
    document.addEventListener('pointerdown', outside)
    window.addEventListener('scroll', away, true)
    window.addEventListener('resize', away)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('scroll', away, true)
      window.removeEventListener('resize', away)
    }
  }, [open])
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && open) { event.stopPropagation(); close(true); return }
    if (!open || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
    event.preventDefault()
    const all = items()
    const index = all.indexOf(document.activeElement as HTMLButtonElement)
    all[(index + (event.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus({ preventScroll: true })
  }
  return <div ref={root} className="row-menu relative inline-block" onKeyDown={onKeyDown}>
    <Button ref={trigger} variant="ghost" size="icon-sm" aria-label={`More actions for ${label}`} aria-expanded={open} onClick={toggle}><MoreHorizontal /></Button>
    <div ref={list} hidden={!open} onClickCapture={() => close(true)} style={position ?? undefined}
      className="fixed z-40 grid min-w-44 gap-0.5 rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
      {children}
    </div>
  </div>
}

/** A row-menu item: full-width, left-aligned. */
export function MenuItem({ children, destructive = false, onClick, disabled, ...rest }: { children: ReactNode; destructive?: boolean; onClick: () => void; disabled?: boolean; 'aria-label'?: string }) {
  return <button type="button" disabled={disabled} onClick={onClick} aria-label={rest['aria-label']}
    className={`flex h-10 w-full cursor-pointer items-center rounded-sm px-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:opacity-50 ${destructive ? 'text-destructive' : ''}`}>{children}</button>
}
