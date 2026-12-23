import { Fragment, useMemo, type ReactNode } from 'react'
import { useCameBack, useSessionState } from '../../lib/useSessionState'
import { BookLink } from '../../components/EntityLinks'
import { ChevronDown, ChevronRight } from 'lucide-react'
import SearchBox from '../../components/SearchBox'
import { Badge } from '../../components/ui/badge'
import { Card, CardDescription, CardHeader, CardTitle } from '../../components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { matchesSearch } from '../../domain/search'
import { stockLedger, type StockDay } from '../../domain/stockLedger'
import { cn } from '../../lib/utils'
import type { EntityEnvelope } from '../../types/domain'

type Of<K extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: K }>

interface Props {
  fairId: string
  fairField: ReactNode
  books: Of<'Book'>[]
  supplies: Of<'BookSupply'>[]
  partners: Of<'Partner'>[]
  movements: Of<'InventoryMovement'>[]
  /** "MRP ₹200.00", and which price line when a book has more than one. */
  priceLabel: (supply: Of<'BookSupply'>) => string
}

const LOW = 2

/** "−1" for other movements, shown only when there are some. */
const signed = (value: number) => value > 0 ? `+${value}` : value < 0 ? `−${-value}` : '0'

/** One table for both a book's days and the whole fair's. */
function DaysTable({ label, days, showOther }: { label: string; days: StockDay[]; showOther: boolean }) {
  return <Table aria-label={label}>
    <TableHeader><TableRow>
      <TableHead>Day</TableHead><TableHead className="text-right">Received</TableHead><TableHead className="text-right">Sold</TableHead>
      <TableHead className="text-right">Left</TableHead>{showOther && <TableHead className="text-right">Other</TableHead>}
    </TableRow></TableHeader>
    <TableBody>{days.map((day) => <TableRow key={day.date}>
      <TableCell className="whitespace-nowrap">{day.date}</TableCell>
      <TableCell className="text-right tabular-nums">{day.received}</TableCell>
      <TableCell className="text-right tabular-nums">{day.sold}</TableCell>
      <TableCell className="text-right font-medium tabular-nums">{day.left}</TableCell>
      {showOther && <TableCell className="text-right text-muted-foreground tabular-nums">{day.other ? signed(day.other) : ''}</TableCell>}
    </TableRow>)}</TableBody>
  </Table>
}

/**
 * The fair's stock at a glance: for each book, copies received, sold and left, with sold-out and low books marked.
 * Tapping a book shows it day by day; the whole fair is also listed day by day.
 */
export default function StockTab({ fairId, fairField, books, supplies, partners, movements, priceLabel }: Props) {
  // Back from a book's page finds the search and the open book as they were.
  const restore = useCameBack()
  const [search, setSearch] = useSessionState('stock.search', '', restore)
  const [open, setOpen] = useSessionState('stock.open', '', restore)
  const ledger = useMemo(() => stockLedger(movements, fairId), [movements, fairId])
  const bookById = useMemo(() => new Map(books.map((book) => [book.id, book])), [books])
  const partnerName = useMemo(() => new Map(partners.map((partner) => [partner.id, partner.name])), [partners])

  const rows = useMemo(() => [...ledger.books.entries()].map(([supplyId, stock]) => {
    const supply = supplies.find((item) => item.id === supplyId)
    const book = supply ? bookById.get(supply.bookId) : undefined
    const creator = book ? partnerName.get(book.creatorPartnerId) ?? '' : ''
    const supplier = supply ? partnerName.get(supply.settlementPartnerId) ?? '' : ''
    return { supplyId, supply, title: book?.title ?? 'Unknown book', creator, supplier, stock }
  }).sort((a, b) => a.creator.localeCompare(b.creator) || a.title.localeCompare(b.title)), [ledger, supplies, bookById, partnerName])

  const shown = rows.filter((row) => matchesSearch(search, row.title, row.creator, row.supplier))
  const totals = shown.reduce((sum, row) => ({ received: sum.received + row.stock.received, sold: sum.sold + row.stock.sold, other: sum.other + row.stock.other, left: sum.left + row.stock.left }), { received: 0, sold: 0, other: 0, left: 0 })
  const anyOther = rows.some((row) => row.stock.other !== 0)
  const tile = (label: string, value: number, tone = '') => <div className="grid gap-1 rounded-xl border bg-card p-4">
    <span className="text-sm text-muted-foreground">{label}</span>
    <span className={cn('text-3xl font-semibold tabular-nums', tone)}>{value}</span>
  </div>

  return <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
    <Card>
      <CardHeader><CardTitle>Stock</CardTitle><CardDescription>Copies received, sold and left at this fair. Tap a book to see it day by day.</CardDescription></CardHeader>
      <div className="max-w-sm">{fairField}</div>
    </Card>
    {!fairId ? <p className="text-sm text-muted-foreground">Choose a fair to see its stock.</p> : <>
      <div role="group" aria-label="Fair totals" className="grid grid-cols-3 gap-3">
        {tile('Received', totals.received)}
        {tile('Sold', totals.sold, 'text-primary')}
        {tile('Left', totals.left)}
      </div>
      <Card>
        <SearchBox value={search} onChange={setSearch} />
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">No books have been received at this fair yet. Add them in Receive books.</p> : <Table aria-label="Stock by book">
          <TableHeader><TableRow>
            <TableHead>Book</TableHead><TableHead className="text-right">Received</TableHead><TableHead className="text-right">Sold</TableHead><TableHead className="text-right">Left</TableHead>
          </TableRow></TableHeader>
          <TableBody>{shown.map((row) => {
            const expanded = open === row.supplyId
            return <Fragment key={row.supplyId}>
              <TableRow className={cn(expanded && 'bg-accent')}>
                <TableCell>
                  <button type="button" className="flex min-h-11 w-full cursor-pointer items-start gap-2 text-left" aria-expanded={expanded}
                    aria-label={`${expanded ? 'Hide' : 'Show'} ${row.title} day by day`} onClick={() => setOpen(expanded ? '' : row.supplyId)}>
                    {expanded ? <ChevronDown aria-hidden className="mt-0.5 size-4 shrink-0" /> : <ChevronRight aria-hidden className="mt-0.5 size-4 shrink-0" />}
                    <span className="grid">
                      <span className="font-medium">{row.title}</span>
                      <span className="text-xs text-muted-foreground">{[row.creator, row.supplier !== row.creator && row.supplier && `from ${row.supplier}`, row.supply && priceLabel(row.supply)].filter(Boolean).join(' · ')}</span>
                      {row.stock.other !== 0 && <span className="text-xs text-muted-foreground">{signed(row.stock.other)} from counts, damage or fair close</span>}
                    </span>
                  </button>
                </TableCell>
                <TableCell className="text-right tabular-nums">{row.stock.received}</TableCell>
                <TableCell className="text-right tabular-nums">{row.stock.sold}</TableCell>
                <TableCell className="text-right"><span className="grid justify-items-end gap-1">
                  <span className="text-lg font-semibold tabular-nums">{row.stock.left}</span>
                  {row.stock.left <= 0 ? <Badge variant="destructive">Sold out</Badge> : row.stock.left <= LOW ? <Badge variant="warning">Low</Badge> : null}
                </span></TableCell>
              </TableRow>
              {expanded && <TableRow><TableCell colSpan={4} className="bg-muted/40">
                <DaysTable label={`${row.title} day by day`} days={row.stock.days} showOther={row.stock.other !== 0} />
                {row.supply && <div className="mt-2 flex justify-end"><BookLink bookId={row.supply.bookId} title={row.title} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary">
                  All about {row.title}, every fair <ChevronRight aria-hidden className="size-4" />
                </BookLink></div>}
              </TableCell></TableRow>}
            </Fragment>
          })}</TableBody>
          <TableFooter><TableRow>
            <TableCell className="font-semibold">Total{search ? ' shown' : ''}{totals.other !== 0 && <span className="block text-xs font-normal text-muted-foreground">{signed(totals.other)} from counts, damage or fair close</span>}</TableCell>
            <TableCell className="text-right font-semibold tabular-nums">{totals.received}</TableCell>
            <TableCell className="text-right font-semibold tabular-nums">{totals.sold}</TableCell>
            <TableCell className="text-right font-semibold tabular-nums">{totals.left}</TableCell>
          </TableRow></TableFooter>
        </Table>}
        {rows.length > 0 && shown.length === 0 && <p className="text-sm text-muted-foreground">No books match this search.</p>}
      </Card>
      {ledger.days.length > 0 && <Card>
        <CardHeader><CardTitle>Day by day</CardTitle><CardDescription>All books at this fair: copies received and sold each day, and left that evening.</CardDescription></CardHeader>
        <DaysTable label="Fair day by day" days={ledger.days} showOther={anyOther} />
      </Card>}
    </>}
  </div>
}
