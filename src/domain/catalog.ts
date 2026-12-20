import type { EntityEnvelope } from '../types/domain'

type Partner = Extract<EntityEnvelope, { type: 'Partner' }>
type Book = Extract<EntityEnvelope, { type: 'Book' }>
type BookSupply = Extract<EntityEnvelope, { type: 'BookSupply' }>

export interface Catalog { partners: Partner[]; books: Book[]; supplies: BookSupply[] }

/** Active partners and books, and active supplies whose book and settlement partner are also active. */
export function activeCatalog({ partners, books, supplies }: Catalog): Catalog {
  const activePartners = partners.filter((partner) => partner.active)
  const activeBooks = books.filter((book) => book.active)
  const partnerIds = new Set(activePartners.map((partner) => partner.id))
  const bookIds = new Set(activeBooks.map((book) => book.id))
  return {
    partners: activePartners,
    books: activeBooks,
    supplies: supplies.filter((supply) => supply.active && bookIds.has(supply.bookId) && partnerIds.has(supply.settlementPartnerId)),
  }
}

export interface SalesCatalogGroup { creator: Partner; books: Array<{ book: Book; supplies: BookSupply[] }> }

/** Sellable books grouped by their creator, whatever the creator's partner type. */
export function salesCatalog(catalog: Catalog): SalesCatalogGroup[] {
  const visible = activeCatalog(catalog)
  return visible.partners.flatMap((creator) => {
    const books = visible.books
      .filter((book) => book.creatorPartnerId === creator.id)
      .map((book) => ({ book, supplies: visible.supplies.filter((supply) => supply.bookId === book.id) }))
      .filter((entry) => entry.supplies.length > 0)
    return books.length ? [{ creator, books }] : []
  })
}
