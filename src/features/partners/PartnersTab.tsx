import { shareLabel } from '../../domain/shareBasis'
import { useEffect, useMemo, useState } from 'react'
import { repository } from '../../db/localRepository'
import { FinancialService } from '../../services/finance'
import { sortByName } from '../../domain/alphabetFilter'
import { TILE_COLORS, artistColors } from '../../domain/tileColors'
import { Button } from '../../components/ui/button'
import { Badge, StatusBadge } from '../../components/ui/badge'
import { cn } from '../../lib/utils'
import AddPartnerForm from './AddPartnerForm'
import { BackButton } from '../../components/EntityLinks'
import PartnerPage from './PartnerPage'
import type { Partner, TabProps } from './usePartnersData'

const money = (paise: number) => `₹${(Math.abs(paise) / 100).toFixed(2)}`

/** Everything about partners starts here: a card per partner, and a tap opens their page. */
export default function PartnersTab(props: TabProps & {
  /** The partner whose page is open ('' for the cards); kept by the screen so it can hide the card filters. */
  openId: string
  setOpenId: (partnerId: string) => void
}) {
  const { data, shown, openId, setOpenId } = props
  const { partners, books, supplies, stock } = data
  const [adding, setAdding] = useState(false)
  const [balances, setBalances] = useState<Record<string, number>>({})
  useEffect(() => {
    let cancelled = false
    void new FinancialService(repository).partnerBalances().then((loaded) => { if (!cancelled) setBalances(loaded) })
    return () => { cancelled = true }
  }, [data])

  const colors = useMemo(() => artistColors(sortByName(partners, (partner) => partner.name).map((partner) => partner.id)), [partners])
  /** Books a partner created or supplies, and their copies in stock at all fairs. */
  const summary = (partner: Partner) => {
    const theirBooks = books.filter((book) => book.creatorPartnerId === partner.id || supplies.some((supply) => supply.bookId === book.id && supply.settlementPartnerId === partner.id))
    const unpriced = theirBooks.filter((book) => !supplies.some((supply) => supply.bookId === book.id)).length
    const copies = supplies.filter((supply) => supply.settlementPartnerId === partner.id).reduce((sum, supply) => sum + Math.max(0, stock[supply.id] ?? 0), 0)
    return { bookCount: theirBooks.length, unpriced, copies, titles: theirBooks.map((book) => book.title) }
  }

  const open = partners.find((partner) => partner.id === openId)
  // On a partner's page every one of their books shows, whatever the cards were filtered by.
  if (open) return <PartnerPage key={open.id} {...props} shown={() => true} partner={open} balancePaise={balances[open.id] ?? 0} colorClass={TILE_COLORS[colors.get(open.id) ?? 'teal'].swatch}
    onBack={() => setOpenId('')} onDeleted={() => setOpenId('')} />
  // An old address (a deleted partner, or the back gesture after deleting one).
  if (openId) return data.loaded ? <div className="grid gap-3">
    <BackButton fallbackLabel="All partners" onFallback={() => setOpenId('')} names={{ partner: (id) => partners.find((item) => item.id === id)?.name, book: (id) => data.books.find((item) => item.id === id)?.title }} />
    <p className="text-sm text-muted-foreground">This partner was not found. They may have been deleted.</p>
  </div> : null

  const visible = sortByName(partners, (partner) => partner.name).filter((partner) => shown(partner.name, ...summary(partner).titles))
  return <div className="grid gap-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-muted-foreground">{partners.length} {partners.length === 1 ? 'partner' : 'partners'} · tap one to see and change everything about them</p>
      {!adding && <Button onClick={() => setAdding(true)}>Add partner</Button>}
    </div>
    {adding && <AddPartnerForm {...props} onCancel={() => setAdding(false)} onCreated={(id) => { setAdding(false); setOpenId(id) }} />}
    <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
      {visible.map((partner) => {
        const { bookCount, unpriced, copies } = summary(partner)
        const balance = balances[partner.id] ?? 0
        return <button key={partner.id} type="button" aria-label={`Open ${partner.name}`} onClick={() => setOpenId(partner.id)}
          className={cn('grid min-h-32 cursor-pointer content-start gap-2 rounded-xl border bg-card p-4 text-left shadow-xs transition-colors hover:bg-accent active:scale-[0.99]', !partner.active && 'opacity-60')}>
          <span className="flex items-center gap-3">
            <span aria-hidden className={cn('grid size-10 shrink-0 place-items-center rounded-full text-base font-semibold text-white', TILE_COLORS[colors.get(partner.id) ?? 'teal'].swatch)}>{partner.name.slice(0, 1).toUpperCase()}</span>
            <span className="grid min-w-0">
              <strong className="truncate font-semibold">{partner.name}</strong>
              <small className="text-xs text-muted-foreground"><span className="capitalize">{partner.partnerType}</span> · {shareLabel(partner)}</small>
            </span>
          </span>
          <span className="flex flex-wrap gap-1.5">
            {partner.member && <Badge variant="secondary">Member</Badge>}
            {!partner.active && <StatusBadge status="inactive" />}
            {unpriced > 0 && <Badge variant="warning">{unpriced} without a price</Badge>}
          </span>
          <span className="mt-auto flex flex-wrap justify-between gap-x-3 text-sm text-muted-foreground tabular-nums">
            <span>{bookCount} {bookCount === 1 ? 'book' : 'books'} · {copies} in stock</span>
            {balance !== 0 && <span className={balance > 0 ? 'text-foreground' : 'text-destructive'}>{balance > 0 ? `Owed ${money(balance)}` : `Owes ${money(balance)}`}</span>}
          </span>
        </button>
      })}
    </div>
    {partners.length === 0 && !adding && <p className="text-sm text-muted-foreground">No partners yet. Add the creators and publishers whose books you sell.</p>}
    {partners.length > 0 && visible.length === 0 && <p className="text-sm text-muted-foreground">No partners match this filter.</p>}
  </div>
}

