import { avatarColour } from '../../lib/sections'
import { inactiveBooksInPack } from '../../services/comboPacks'
import { useMemo, useState } from 'react'
import AlphabetFilter from '../../components/AlphabetFilter'
import SearchBox from '../../components/SearchBox'
import { matchesAlphabetFilter, sortByName } from '../../domain/alphabetFilter'
import type { SalesCatalogGroup } from '../../domain/catalog'
import { supplyPriceAtDate } from '../../domain/pricing'
import { matchesSearch } from '../../domain/search'
import { ChevronDown } from 'lucide-react'
import { Card, CardDescription, CardHeader, CardTitle } from '../../components/ui/card'
import { FilterBar } from '../../components/SearchBox'
import { cn } from '../../lib/utils'
import { money, type Book, type BookSupply, type ComboPack, type DraftLine, type Partner } from './types'

interface Props {
  catalogGroups: SalesCatalogGroup[]
  partnersById: Map<string, Partner>
  stock: Record<string, number>
  lines: DraftLine[]
  date: string
  onAdd: (supply: BookSupply) => void
  packs: ComboPack[]
  booksById: Map<string, Book>
  suppliesById: Map<string, BookSupply>
  /** True when one more of the pack would need more copies of some book than the fair has. */
  packAtLimit: (pack: ComboPack) => boolean
  onAddPack: (pack: ComboPack) => void
}

export default function Catalog({ catalogGroups, partnersById, stock, lines, date, onAdd, packs, booksById, suppliesById, packAtLimit, onAddPack }: Props) {
  const [search, setSearch] = useState('')
  const [creatorLetter, setCreatorLetter] = useState('')
  const [expandedCreator, setExpandedCreator] = useState('')
  const searching = search.trim() !== ''
  const inCart = useMemo(() => new Map(lines.map((line) => [line.supply.id, line.quantity])), [lines])

  const cards = useMemo(() => {
    const supplierName = (supply: BookSupply) => partnersById.get(supply.settlementPartnerId)?.name ?? ''
    return sortByName(catalogGroups, (group) => group.creator.name)
      .filter((group) => matchesAlphabetFilter(group.creator.name, creatorLetter))
      .map((group) => ({
        creator: group.creator,
        books: sortByName(group.books, (entry) => entry.book.title).map((entry) => ({
          book: entry.book,
          supplies: sortByName(
            entry.supplies.filter((supply) => matchesSearch(search, entry.book.title, group.creator.name, supplierName(supply))),
            supplierName,
          ),
        })).filter((entry) => entry.supplies.length > 0),
      }))
      .filter((card) => card.books.length > 0)
  }, [catalogGroups, partnersById, search, creatorLetter])

  return <section className="grid gap-3">
    <h2 className="text-base font-semibold">Choose books</h2>
    <FilterBar>
      <SearchBox value={search} onChange={setSearch} />
      <AlphabetFilter label="Creator first letter" value={creatorLetter} onChange={setCreatorLetter} />
    </FilterBar>
    {packs.length > 0 && <Card>
      <CardHeader><div className="grid gap-1"><CardTitle>Combo packs</CardTitle><CardDescription>Books sold together for one price.</CardDescription></div></CardHeader>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {packs.map((pack) => {
          const titles = pack.items.map((item) => booksById.get(suppliesById.get(item.bookSupplyId)?.bookId ?? '')?.title ?? 'Book')
          const mrp = pack.items.reduce((sum, item) => { const supply = suppliesById.get(item.bookSupplyId); return sum + (supply ? supplyPriceAtDate(supply, date).mrpPaise : 0) }, 0)
          const inactive = inactiveBooksInPack(pack, [...suppliesById.values()], [...booksById.values()])
          const soldOut = packAtLimit(pack)
          return <button className="grid cursor-pointer content-start gap-1 rounded-lg border bg-card p-3 text-left shadow-xs transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50" key={pack.id} aria-label={`Add ${pack.name} combo pack`} disabled={soldOut || inactive.length > 0} onClick={() => onAddPack(pack)}>
            <strong className="font-medium">{pack.name}</strong>
            <small className="text-sm text-muted-foreground">{titles.join(' + ')}</small>
            <span className="tabular-nums">Pack {money(pack.pricePaise)}</span>
            {mrp > pack.pricePaise && <small className="text-sm text-success tabular-nums">Save {money(mrp - pack.pricePaise)}</small>}
            {inactive.length > 0
              ? <span className="text-sm text-destructive">{inactive.join(', ')} {inactive.length === 1 ? 'is' : 'are'} inactive</span>
              : <span className="text-sm font-medium text-primary">{soldOut ? 'Out of stock' : '+ Add to cart'}</span>}
          </button>
        })}
      </div>
    </Card>}
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      {cards.map(({ creator, books }) => {
        const open = searching || expandedCreator === creator.id
        const available = books.reduce((sum, entry) => sum + entry.supplies.reduce((inner, supply) => inner + (stock[supply.id] ?? 0), 0), 0)
        return <Card className="gap-3 p-0" key={creator.id}>
          <button className="flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-5 py-3 text-left hover:bg-accent/50" aria-expanded={open} onClick={() => setExpandedCreator(expandedCreator === creator.id ? '' : creator.id)}>
            <span className="flex items-center gap-3"><span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-full text-sm font-semibold', avatarColour(creator.name))}>{creator.name.trim().charAt(0).toUpperCase()}</span><span className="grid"><strong className="font-medium">{creator.name}</strong><small className="text-sm text-muted-foreground">{books.length} books · {available} available</small></span></span>
            <span className="flex items-center gap-1 text-sm text-muted-foreground">{open ? 'Close' : 'Browse'}<ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden /></span>
          </button>
          {open && <div className="grid grid-cols-1 gap-3 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-3">
            {books.flatMap(({ book, supplies }) => supplies.map((supply) => {
              const quantity = inCart.get(supply.id) ?? 0
              const stocked = stock[supply.id] ?? 0
              const price = supplyPriceAtDate(supply, date)
              return <button className="grid cursor-pointer content-start gap-1 rounded-lg border bg-card p-3 text-left shadow-xs transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50" key={supply.id} disabled={stocked <= quantity} onClick={() => onAdd(supply)}>
                <strong className="font-medium">{book.title}</strong>
                <small className="text-sm text-muted-foreground">{partnersById.get(supply.settlementPartnerId)?.name ?? creator.name}</small>
                <span className="tabular-nums">Sale {money(price.salePricePaise)}</span>
                <small className="text-sm text-muted-foreground">{quantity > 0 ? `${quantity} in cart · ` : ''}{Math.max(0, stocked - quantity)} available</small>
                <span className="text-sm font-medium text-primary">{stocked <= quantity ? 'Out of stock' : quantity > 0 ? '+ Add another' : '+ Add to cart'}</span>
              </button>
            }))}
          </div>}
        </Card>
      })}
      {catalogGroups.length === 0 && <p className="text-sm text-muted-foreground">Add active books and their prices in Partners before recording sales.</p>}
      {catalogGroups.length > 0 && cards.length === 0 && <p className="text-sm text-muted-foreground">No books match this search.</p>}
    </div>
  </section>
}
