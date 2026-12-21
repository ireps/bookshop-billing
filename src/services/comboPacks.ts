import type { LocalRepository } from '../db/localRepository'
import { toLocalRecord } from '../db/localRepository'
import { largestRemainderAllocation, supplyPriceAtDate } from '../domain/pricing'
import { todayLocal } from '../domain/dates'
import type { ComboPackItem, EntityEnvelope } from '../types/domain'

export type ComboPack = Extract<EntityEnvelope, { type: 'ComboPack' }>
type Supply = Extract<EntityEnvelope, { type: 'BookSupply' }>
type SalesLine = Extract<EntityEnvelope, { type: 'SalesLine' }>
type Book = Extract<EntityEnvelope, { type: 'Book' }>

/** Titles of the pack's books that can't be sold: the price line or the book is inactive, or it is gone. */
export function inactiveBooksInPack(pack: Pick<ComboPack, 'items'>, supplies: Supply[], books: Book[], only?: (bookSupplyId: string) => boolean) {
  return pack.items.filter((item) => !only || only(item.bookSupplyId)).flatMap((item) => {
    const supply = supplies.find((entry) => entry.id === item.bookSupplyId)
    const book = supply && books.find((entry) => entry.id === supply.bookId)
    if (supply && book && supply.active !== false && book.active !== false) return []
    return [book?.title ?? 'A deleted book']
  })
}

/** The message shown when a pack can't be sold because of inactive books. */
export function inactivePackMessage(packName: string, titles: string[]) {
  return `${packName} has an inactive book: ${titles.join(', ')}. Make it active again in Partners, or take it out of the pack.`
}

function refuseInactive(titles: string[]) {
  if (titles.length) throw new Error(`${titles.join(', ')} ${titles.length === 1 ? 'is' : 'are'} inactive. Make it active again in Partners, or choose another book.`)
}

/** Checks a pack against its books' current MRPs. Throws a message for the screen. */
export function validatePack(pack: Pick<ComboPack, 'name' | 'pricePaise' | 'items'>, supplies: Supply[], date = todayLocal(), checkMrp = true, books?: Book[]) {
  if (!pack.name.trim()) throw new Error('Pack name is required')
  if (pack.items.length < 2) throw new Error('A combo pack needs at least two books')
  if (new Set(pack.items.map((item) => item.bookSupplyId)).size !== pack.items.length) throw new Error('A book is in the pack twice')
  let totalMrp = 0
  for (const item of pack.items) {
    const supply = supplies.find((entry) => entry.id === item.bookSupplyId)
    if (!supply) throw new Error('A book in the pack was not found')
    totalMrp += supplyPriceAtDate(supply, date).mrpPaise
    if (!Number.isInteger(item.packShareBps) || item.packShareBps < 0 || item.packShareBps > 10_000) throw new Error('Each book’s part of the pack price must be between 0% and 100%')
    if (!Number.isInteger(item.storeShareBps) || item.storeShareBps < 0 || item.storeShareBps > 10_000) throw new Error('OnlyCartoons share must be between 0% and 100%')
    const mrp = supplyPriceAtDate(supply, date).mrpPaise
    if (checkMrp && item.pricePaise !== undefined && item.pricePaise > mrp) {
      const title = books?.find((book) => book.id === supply.bookId)?.title ?? 'A book'
      throw new Error(`${title} can’t be priced above its MRP (₹${(mrp / 100).toFixed(2)}) in the pack`)
    }
  }
  if (pack.items.reduce((sum, item) => sum + item.packShareBps, 0) !== 10_000) throw new Error('The books’ parts of the pack price must add up to 100%')
  if (!Number.isSafeInteger(pack.pricePaise) || pack.pricePaise <= 0) throw new Error('Pack price must be more than zero')
  if (checkMrp && pack.pricePaise > totalMrp) throw new Error('Pack price cannot be more than the books’ total MRP')
}

/**
 * When every book has its own price in the pack, the pack price is those prices added up and the
 * shares are worked out from them. Packs saved with shares only are returned unchanged.
 */
export function withBookPrices<T extends Pick<ComboPack, 'pricePaise' | 'items'>>(pack: T): T {
  if (!pack.items.length || !pack.items.every((item) => item.pricePaise !== undefined)) return pack
  const prices = pack.items.map((item) => item.pricePaise as number)
  if (prices.some((price) => !Number.isSafeInteger(price) || price < 0)) throw new Error('Each book’s price in the pack must be zero or more')
  const total = prices.reduce((sum, price) => sum + price, 0)
  if (total <= 0) throw new Error('Pack price must be more than zero')
  if (pack.pricePaise !== total) throw new Error('The books’ prices in the pack must add up to the pack price')
  const shares = largestRemainderAllocation(prices, 10_000)
  return { ...pack, items: pack.items.map((item, index) => ({ ...item, packShareBps: shares[index] })) }
}

/** Each book's price in the pack: its own price, or (for older packs) its share of the pack price. */
export function bookPricesInPack(pack: Pick<ComboPack, 'pricePaise' | 'items'>): number[] {
  if (pack.items.every((item) => item.pricePaise !== undefined)) return pack.items.map((item) => item.pricePaise as number)
  return largestRemainderAllocation(pack.items.map((item) => item.packShareBps), pack.pricePaise)
}

/** Splits a bill's lines into the packs sold on it (for editing the bill) and its ordinary lines. */
export function packsOnBill(lines: SalesLine[]) {
  const packs = new Map<string, number>()
  const otherLines: SalesLine[] = []
  for (const line of lines) {
    // Every book of a pack is on the bill once per pack sold, so any one of its lines gives the pack count.
    if (line.comboPackId) packs.set(line.comboPackId, line.quantity)
    else otherLines.push(line)
  }
  return { packs: [...packs].map(([comboPackId, quantity]) => ({ comboPackId, quantity })), otherLines }
}

/** Combo packs: books from any creators sold together for one price, each book with its own OnlyCartoons share. */
export class ComboPackService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }

  list() { return this.repository.getAll('ComboPack') as Promise<ComboPack[]> }

  async create(raw: { name: string; pricePaise: number; items: ComboPackItem[]; active: boolean }) {
    const input = withBookPrices(raw)
    const supplies = await this.supplies()
    const books = await this.books()
    validatePack(input, supplies, todayLocal(), true, books)
    refuseInactive(inactiveBooksInPack(input, supplies, books))
    const pack: ComboPack = { type: 'ComboPack', id: crypto.randomUUID(), ...input, name: input.name.trim(), updatedAt: new Date().toISOString() }
    await this.repository.put(pack, pack.id)
    return pack
  }

  async update(raw: ComboPack, reason: string) {
    if (!reason.trim()) throw new Error('A reason for editing the pack is required')
    const previous = (await this.list()).find((item) => item.id === raw.id)
    if (!previous) throw new Error('Combo pack not found')
    // Only a new price, new books or new shares are checked against today's MRP, so an old pack can still be renamed or made inactive.
    // Book prices are compared as amounts, so a pack saved with shares only keeps its shares when its terms don't change.
    const termsOf = (item: Pick<ComboPack, 'pricePaise' | 'items'>) => {
      const prices = bookPricesInPack(item)
      return JSON.stringify([item.pricePaise, item.items.map((entry, index) => [entry.bookSupplyId, entry.storeShareBps, prices[index]])])
    }
    const termsChanged = termsOf(raw) !== termsOf(previous)
    const pack = termsChanged ? withBookPrices(raw) : { ...raw, pricePaise: previous.pricePaise, items: previous.items }
    const supplies = await this.supplies()
    validatePack(pack, supplies, todayLocal(), termsChanged, await this.books())
    // Books already in the pack may have gone inactive since; only books being added must be active.
    const before = new Set(previous.items.map((item) => item.bookSupplyId))
    refuseInactive(inactiveBooksInPack(pack, supplies, await this.books(), (id) => !before.has(id)))
    const updated: ComboPack = { ...pack, name: pack.name.trim(), updatedAt: new Date().toISOString() }
    const audit: Extract<EntityEnvelope, { type: 'AuditLog' }> = {
      type: 'AuditLog', id: crypto.randomUUID(), entityType: 'ComboPack', entityId: pack.id, operation: 'combopack-edited',
      beforeSnapshot: previous, afterSnapshot: updated, reason: reason.trim(), createdAt: updated.updatedAt,
    }
    await this.repository.applyChanges([updated, audit].map((payload) => toLocalRecord(payload, payload.id)), [])
  }

  private supplies() { return this.repository.getAll('BookSupply') as Promise<Supply[]> }
  private books() { return this.repository.getAll('Book') as Promise<Book[]> }
}
