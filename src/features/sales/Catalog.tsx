import { inactiveBooksInPack } from '../../services/comboPacks'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Dialog } from '../../components/Dialog'
import { Button } from '../../components/ui/button'
import SearchBox from '../../components/SearchBox'
import { sortByName } from '../../domain/alphabetFilter'
import type { SalesCatalogGroup } from '../../domain/catalog'
import { supplyPriceAtDate } from '../../domain/pricing'
import { matchesSearch } from '../../domain/search'
import { cn } from '../../lib/utils'
import { TILE_COLORS, artistColors, tileColorOf } from '../../domain/tileColors'
import type { SoldCounts } from './useSalesData'
import { money, type Book, type BookSupply, type ComboPack, type Partner } from './types'

interface Props {
  catalogGroups: SalesCatalogGroup[]
  partnersById: Map<string, Partner>
  stock: Record<string, number>
  date: string
  /** Copies of a book already in the bill, as single books and inside packs. */
  usedInCart: (supplyId: string) => number
  onAdd: (supply: BookSupply) => void
  packs: ComboPack[]
  booksById: Map<string, Book>
  suppliesById: Map<string, BookSupply>
  /** True when one more of the pack would need more copies of some book than the fair has. */
  packAtLimit: (pack: ComboPack) => boolean
  /** How many of a pack are in the bill. */
  packsInBill: (packId: string) => number
  onAddPack: (pack: ComboPack) => void
  /** Copies sold per price line, at this fair and at all fairs: best sellers come first. */
  sold: SoldCounts
  /** Press and hold a tile: add this many copies at once. */
  onAddCopies: (supply: BookSupply, count: number) => void
  /** Copies of a book that can still go on the bill. */
  roomFor: (supplyId: string) => number
}

const COMBOS = '__combos__'
const gridClass = 'grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3'
const tileClass = 'relative flex select-none [-webkit-touch-callout:none] min-h-24 cursor-pointer flex-col gap-0.5 rounded-lg border bg-card p-3 text-left shadow-xs transition-colors hover:bg-accent active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50'

/** Every book as a tile, narrowed by search or one tap on an artist. Combo packs are tiles too. */
export default function Catalog({ catalogGroups, partnersById, stock, date, usedInCart, onAdd, packs, booksById, suppliesById, packAtLimit, packsInBill, onAddPack, sold, onAddCopies, roomFor }: Props) {
  const [search, setSearch] = useState('')
  const [artist, setArtist] = useState('')
  const [order, setOrder] = useState<'best' | 'name'>('best')
  // Press and hold a tile to pick how many copies to add; the tap that ends the hold adds nothing more.
  const [holding, setHolding] = useState<{ supply: BookSupply; title: string }>()
  const holdTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const held = useRef(false)
  const startHold = (supply: BookSupply, title: string) => {
    held.current = false
    clearTimeout(holdTimer.current)
    holdTimer.current = setTimeout(() => { held.current = true; setHolding({ supply, title }) }, 500)
  }
  const endHold = () => clearTimeout(holdTimer.current)
  useEffect(() => () => clearTimeout(holdTimer.current), [])
  // Colours follow every partner in name order, so an artist keeps their colour whatever is filtered.
  const colorByArtist = useMemo(() => artistColors(sortByName([...partnersById.values()], (partner) => partner.name).map((partner) => partner.id)), [partnersById])
  const creators = useMemo(() => sortByName(catalogGroups.map((group) => group.creator), (creator) => creator.name), [catalogGroups])

  const tiles = useMemo(() => {
    const supplierName = (supply: BookSupply) => partnersById.get(supply.settlementPartnerId)?.name ?? ''
    return catalogGroups
      .filter((group) => !artist || group.creator.id === artist)
      .flatMap((group) => group.books.flatMap((entry) => entry.supplies
        .filter((supply) => matchesSearch(search, entry.book.title, group.creator.name, supplierName(supply)))
        .map((supply) => ({ book: entry.book, creator: group.creator, supply, supplier: supplierName(supply), shared: entry.supplies.length > 1 }))))
      .sort((a, b) => (order === 'best'
        ? (sold.fair[b.supply.id] ?? 0) - (sold.fair[a.supply.id] ?? 0) || (sold.all[b.supply.id] ?? 0) - (sold.all[a.supply.id] ?? 0)
        : 0)
        || a.book.title.localeCompare(b.book.title, undefined, { sensitivity: 'base' }) || a.supplier.localeCompare(b.supplier))
  }, [catalogGroups, partnersById, search, artist, order, sold])

  // Tiles are grouped by author. With Best sellers, the authors who sell most come first; with A–Z, by name.
  const authorGroups = useMemo(() => {
    const groups = new Map<string, { creator: Partner; tiles: typeof tiles; fair: number; all: number }>()
    for (const tile of tiles) {
      const group = groups.get(tile.creator.id) ?? { creator: tile.creator, tiles: [], fair: 0, all: 0 }
      group.tiles.push(tile)
      group.fair += sold.fair[tile.supply.id] ?? 0
      group.all += sold.all[tile.supply.id] ?? 0
      groups.set(tile.creator.id, group)
    }
    const byName = (a: { creator: Partner }, b: { creator: Partner }) => a.creator.name.localeCompare(b.creator.name, undefined, { sensitivity: 'base' })
    return [...groups.values()].sort((a, b) => (order === 'best' ? b.fair - a.fair || b.all - a.all : 0) || byName(a, b))
  }, [tiles, sold, order])

  const titlesOf = (pack: ComboPack) => pack.items.map((item) => booksById.get(suppliesById.get(item.bookSupplyId)?.bookId ?? '')?.title ?? 'Book')
  const shownPacks = artist && artist !== COMBOS ? [] : packs.filter((pack) => matchesSearch(search, pack.name, ...titlesOf(pack)))
  const showBooks = artist !== COMBOS

  const chip = (id: string, label: string) => <button key={id || 'all'} type="button" aria-pressed={artist === id}
    className={cn('h-11 shrink-0 cursor-pointer rounded-full border px-4 text-sm font-medium transition-colors', artist === id ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-accent')}
    onClick={() => setArtist(id)}>{label}</button>

  return <section className="grid gap-3" aria-label="Books">
    <div className="flex flex-wrap items-center gap-2">
      <div className="min-w-48 flex-1 [&_input]:h-12"><SearchBox value={search} onChange={setSearch} /></div>
      <div className="inline-flex gap-1 rounded-lg bg-muted p-1" role="group" aria-label="Order">
        {([['best', 'Best sellers'], ['name', 'A–Z']] as const).map(([key, text]) => <button key={key} type="button" aria-pressed={order === key}
          className={cn('h-10 cursor-pointer rounded-md px-4 text-sm font-medium text-muted-foreground', order === key && 'bg-card text-foreground shadow-xs')}
          onClick={() => setOrder(key)}>{text}</button>)}
      </div>
    </div>
    {/* Every author button is in view: they wrap onto more lines instead of scrolling sideways. */}
    <div className="flex flex-wrap gap-2" role="group" aria-label="Artists">
      {chip('', 'All')}
      {packs.length > 0 && chip(COMBOS, 'Combo packs')}
      {creators.map((creator) => chip(creator.id, creator.name))}
    </div>
    {shownPacks.length > 0 && <section className="grid gap-2" aria-label="Combo packs">
      <h3 className="flex items-baseline gap-2 text-sm font-semibold">Combo packs<span className="text-xs font-normal text-muted-foreground">{shownPacks.length}</span></h3>
      <div className={gridClass}>
      {shownPacks.map((pack) => {
        const titles = titlesOf(pack)
        const mrp = pack.items.reduce((sum, item) => { const supply = suppliesById.get(item.bookSupplyId); return sum + (supply ? supplyPriceAtDate(supply, date).mrpPaise : 0) }, 0)
        const inactive = inactiveBooksInPack(pack, [...suppliesById.values()], [...booksById.values()])
        const soldOut = packAtLimit(pack)
        const inBill = packsInBill(pack.id)
        return <button className={cn(tileClass, 'border-primary/40 bg-primary/5')} key={pack.id} aria-label={`Add ${pack.name} combo pack`} disabled={soldOut || inactive.length > 0} onClick={() => onAddPack(pack)}>
          {inBill > 0 && <span className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{inBill}<span className="sr-only"> in bill</span></span>}
          <strong className="pr-6 font-medium">{pack.name}</strong>
          <small className="line-clamp-1 text-xs text-muted-foreground">{titles.join(' + ')}</small>
          <span className="mt-auto flex items-baseline justify-between gap-2 pt-1"><span className="font-semibold tabular-nums">{money(pack.pricePaise)}</span>{mrp > pack.pricePaise && <small className="text-xs text-success tabular-nums">Save {money(mrp - pack.pricePaise)}</small>}</span>
          {inactive.length > 0 && <span className="text-xs text-destructive">{inactive.join(', ')} {inactive.length === 1 ? 'is' : 'are'} inactive</span>}
          {soldOut && inactive.length === 0 && <span className="text-xs text-muted-foreground">Out of stock</span>}
        </button>
      })}
      </div>
    </section>}
    {showBooks && authorGroups.map(({ creator, tiles: authorTiles }) => <section key={creator.id} className="grid gap-2" aria-label={creator.name}>
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <span aria-hidden className={cn('size-3 shrink-0 rounded-full', TILE_COLORS[colorByArtist.get(creator.id) ?? 'teal'].swatch)} />
        {creator.name}<span className="text-xs font-normal text-muted-foreground">{authorTiles.length} {authorTiles.length === 1 ? 'book' : 'books'}</span>
      </h3>
      <div className={gridClass}>
      {authorTiles.map(({ book, creator, supply, supplier, shared }) => {
        const inBill = usedInCart(supply.id)
        const left = Math.max(0, (stock[supply.id] ?? 0) - inBill)
        const price = supplyPriceAtDate(supply, date)
        const color = tileColorOf(book, colorByArtist)
        return <button className={cn(tileClass, TILE_COLORS[color].tile)} data-color={color} key={supply.id} aria-label={`Add ${book.title} to the bill`} disabled={left === 0}
          onPointerDown={(event) => { if (event.button === 0) startHold(supply, book.title) }} onPointerUp={endHold} onPointerLeave={endHold} onPointerCancel={endHold}
          onContextMenu={(event) => event.preventDefault()}
          onClick={() => { if (held.current) { held.current = false; return } onAdd(supply) }}>
          {inBill > 0 && <span className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{inBill}<span className="sr-only"> in bill</span></span>}
          <strong className="line-clamp-2 pr-6 font-medium leading-snug">{book.title}</strong>
          {/* The author is in the group heading; only a different supplier is shown on the tile. */}
          {shared && supplier !== creator.name && <small className="line-clamp-1 text-xs text-muted-foreground">from {supplier}</small>}
          <span className="mt-auto flex items-baseline justify-between gap-2 pt-1">
            <span className="font-semibold tabular-nums">{money(price.salePricePaise)}</span>
            <small className={cn('text-xs tabular-nums', left <= 2 ? 'font-medium text-warning' : 'text-muted-foreground')}>{left === 0 ? 'None left' : `${left} left`}</small>
          </span>
        </button>
      })}
      </div>
    </section>)}
    {catalogGroups.length === 0 && packs.length === 0 && <p className="text-sm text-muted-foreground">Add active books and their prices in Partners before recording sales.</p>}
    {(catalogGroups.length > 0 || packs.length > 0) && shownPacks.length === 0 && (!showBooks || tiles.length === 0) && <p className="text-sm text-muted-foreground">No books match this search.</p>}
    {holding && (() => {
      const room = roomFor(holding.supply.id)
      const choose = (count: number) => { onAddCopies(holding.supply, count); setHolding(undefined) }
      return <Dialog title={`How many copies of ${holding.title}?`} description={`${room} more can go on this bill.`} onClose={() => setHolding(undefined)}
        footer={<Button variant="outline" onClick={() => setHolding(undefined)}>Cancel</Button>}>
        <div className="grid grid-cols-5 gap-2">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((count) => <Button key={count} variant="outline" className="h-14 text-lg tabular-nums" disabled={count > room} onClick={() => choose(count)}>{count}</Button>)}
        </div>
      </Dialog>
    })()}
  </section>
}
