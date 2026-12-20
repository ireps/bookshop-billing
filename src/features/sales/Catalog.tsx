import { useMemo, useState } from 'react'
import AlphabetFilter from '../../components/AlphabetFilter'
import SearchBox from '../../components/SearchBox'
import { matchesAlphabetFilter, sortByName } from '../../domain/alphabetFilter'
import type { SalesCatalogGroup } from '../../domain/catalog'
import { supplyPriceAtDate } from '../../domain/pricing'
import { matchesSearch } from '../../domain/search'
import { money, type BookSupply, type DraftLine, type Partner } from './types'

interface Props {
  catalogGroups: SalesCatalogGroup[]
  partnersById: Map<string, Partner>
  stock: Record<string, number>
  lines: DraftLine[]
  date: string
  onAdd: (supply: BookSupply) => void
}

export default function Catalog({ catalogGroups, partnersById, stock, lines, date, onAdd }: Props) {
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

  return <>
    <h2 className="section-title">Choose books</h2>
    <SearchBox value={search} onChange={setSearch} />
    <AlphabetFilter label="Creator first letter" value={creatorLetter} onChange={setCreatorLetter} />
    <section className="creator-grid">
      {cards.map(({ creator, books }) => {
        const open = searching || expandedCreator === creator.id
        const available = books.reduce((sum, entry) => sum + entry.supplies.reduce((inner, supply) => inner + (stock[supply.id] ?? 0), 0), 0)
        return <article className="creator-card" key={creator.id}>
          <button className="creator-card-header" aria-expanded={open} onClick={() => setExpandedCreator(expandedCreator === creator.id ? '' : creator.id)}>
            <span><strong>{creator.name}</strong><small>{books.length} books · {available} available</small></span>
            <span>{open ? 'Close' : 'Browse'}</span>
          </button>
          {open && <div className="creator-card-body">
            <div className="book-tile-grid">
              {books.flatMap(({ book, supplies }) => supplies.map((supply) => {
                const quantity = inCart.get(supply.id) ?? 0
                const stocked = stock[supply.id] ?? 0
                const price = supplyPriceAtDate(supply, date)
                return <button className="book-tile" key={supply.id} disabled={stocked <= quantity} onClick={() => onAdd(supply)}>
                  <strong>{book.title}</strong>
                  <small>{partnersById.get(supply.settlementPartnerId)?.name ?? creator.name}</small>
                  <span>Sale {money(price.salePricePaise)}</span>
                  <small>{quantity > 0 ? `${quantity} in cart · ` : ''}{Math.max(0, stocked - quantity)} available</small>
                  <span className="tile-add-label">{stocked <= quantity ? 'Out of stock' : quantity > 0 ? '+ Add another' : '+ Add to cart'}</span>
                </button>
              }))}
            </div>
          </div>}
        </article>
      })}
      {catalogGroups.length === 0 && <p>Add active books and their prices in Partners before recording sales.</p>}
      {catalogGroups.length > 0 && cards.length === 0 && <p>No books match this search.</p>}
    </section>
  </>
}
