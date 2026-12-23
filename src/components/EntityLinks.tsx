import type { ReactNode } from 'react'
import { useAppStore } from '../stores/appStore'
import { cn } from '../lib/utils'
import { ArrowLeft } from 'lucide-react'
import { Button } from './ui/button'
import { routeLabel } from '../domain/routes'

const linkClass = 'cursor-pointer text-left underline-offset-4 hover:underline'

/** A partner's name that opens their page (Partners → their page). */
export function PartnerLink({ partnerId, name, className, children }: { partnerId: string; name: string; className?: string; children?: ReactNode }) {
  const openPartner = useAppStore((state) => state.openPartner)
  return <button type="button" aria-label={`Open ${name}’s page`} className={cn(linkClass, className)} onClick={() => openPartner(partnerId)}>{children ?? name}</button>
}

/** A book title that opens the book's page. */
export function BookLink({ bookId, title, className, children, onOpen }: { bookId: string; title: string; className?: string; children?: ReactNode; onOpen?: () => void }) {
  const openBook = useAppStore((state) => state.openBook)
  return <button type="button" aria-label={`Open ${title}`} className={cn(linkClass, className)} onClick={() => { onOpen?.(); openBook(bookId) }}>{children ?? title}</button>
}

/**
 * The Back button on a partner's or book's page. After following a link it says where you came from (Bills, Finance,
 * another partner) and returns there, to the same place on the page. Opened from the menu, it goes to `fallback`.
 */
export function BackButton({ fallbackLabel, onFallback, names }: {
  fallbackLabel: string
  onFallback: () => void
  names: { partner: (id: string) => string | undefined; book: (id: string) => string | undefined }
}) {
  const last = useAppStore((state) => state.trail.at(-1))
  const goBack = useAppStore((state) => state.goBack)
  const label = last ? routeLabel(last.hash, names) : fallbackLabel
  return <div><Button variant="ghost" className="-ml-3" aria-label={`Back to ${label}`} onClick={() => (last ? goBack() : onFallback())}><ArrowLeft aria-hidden />{label}</Button></div>
}
