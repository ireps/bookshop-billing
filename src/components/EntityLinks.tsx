import type { ReactNode } from 'react'
import { useAppStore } from '../stores/appStore'
import { cn } from '../lib/utils'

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
