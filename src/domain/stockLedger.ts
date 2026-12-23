import type { EntityEnvelope } from '../types/domain'

type Movement = Extract<EntityEnvelope, { type: 'InventoryMovement' }>

/** One day of stock: copies that came in, were sold (less returns and voids), anything else, and what was left that evening. */
export interface StockDay { date: string; received: number; sold: number; other: number; left: number }
export interface BookStock { received: number; sold: number; other: number; left: number; days: StockDay[] }

/**
 * How it splits up:
 * - received: receipts, plus copies carried in from another fair;
 * - sold: sales, less customer returns and voided bills;
 * - other: count corrections, damage, copies sent back or carried on at fair close (usually negative).
 * Left is everything added together.
 */
function kind(movement: Movement, allFairs: boolean): 'received' | 'sold' | 'other' {
  if (movement.movementType === 'receipt') return 'received'
  // Across all fairs a carry-forward only moves copies between fairs, so it isn't new stock.
  if (movement.movementType === 'carry-forward') return movement.quantityDelta > 0 && !allFairs ? 'received' : 'other'
  if (movement.movementType === 'sale') return 'sold'
  if (movement.movementType === 'return' && (movement.sourceType === 'SalesReturn' || movement.sourceType === 'SalesBillVoid')) return 'sold'
  return 'other'
}

function add(days: Map<string, StockDay>, movement: Movement, allFairs: boolean) {
  let day = days.get(movement.businessDate)
  if (!day) { day = { date: movement.businessDate, received: 0, sold: 0, other: 0, left: 0 }; days.set(movement.businessDate, day) }
  const which = kind(movement, allFairs)
  if (which === 'received') day.received += movement.quantityDelta
  else if (which === 'sold') day.sold -= movement.quantityDelta
  else day.other += movement.quantityDelta
}

/** Days oldest first, with the running copies left. */
function ordered(days: Map<string, StockDay>): StockDay[] {
  let left = 0
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date)).map((day) => {
    left += day.received - day.sold + day.other
    return { ...day, left }
  })
}

/** Per book (by price line) and for the whole fair: received, sold, other and left, in total and day by day. Without a fair, all fairs together. */
export function stockLedger(movements: Movement[], fairId?: string) {
  const allFairs = fairId === undefined
  const perBook = new Map<string, Map<string, StockDay>>()
  const fairDays = new Map<string, StockDay>()
  for (const movement of movements) {
    if (!allFairs && movement.fairId !== fairId) continue
    let days = perBook.get(movement.bookSupplyId)
    if (!days) { days = new Map(); perBook.set(movement.bookSupplyId, days) }
    add(days, movement, allFairs)
    add(fairDays, movement, allFairs)
  }
  const books = new Map<string, BookStock>()
  for (const [id, days] of perBook) {
    const list = ordered(days)
    books.set(id, {
      received: list.reduce((sum, day) => sum + day.received, 0),
      sold: list.reduce((sum, day) => sum + day.sold, 0),
      other: list.reduce((sum, day) => sum + day.other, 0),
      left: list.at(-1)?.left ?? 0,
      days: list,
    })
  }
  return { books, days: ordered(fairDays) }
}
