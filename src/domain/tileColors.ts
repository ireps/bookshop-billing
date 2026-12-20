/** Colours a book's tile can have in Sales. Class names are written out in full so Tailwind keeps them. */
export const TILE_COLORS = {
  teal: { name: 'Teal', tile: 'border-teal-300 bg-teal-50 hover:bg-teal-100', swatch: 'bg-teal-400' },
  orange: { name: 'Orange', tile: 'border-orange-300 bg-orange-50 hover:bg-orange-100', swatch: 'bg-orange-400' },
  blue: { name: 'Blue', tile: 'border-blue-300 bg-blue-50 hover:bg-blue-100', swatch: 'bg-blue-400' },
  violet: { name: 'Violet', tile: 'border-violet-300 bg-violet-50 hover:bg-violet-100', swatch: 'bg-violet-400' },
  rose: { name: 'Rose', tile: 'border-rose-300 bg-rose-50 hover:bg-rose-100', swatch: 'bg-rose-400' },
  amber: { name: 'Amber', tile: 'border-amber-300 bg-amber-50 hover:bg-amber-100', swatch: 'bg-amber-400' },
  green: { name: 'Green', tile: 'border-green-300 bg-green-50 hover:bg-green-100', swatch: 'bg-green-400' },
  sky: { name: 'Sky', tile: 'border-sky-300 bg-sky-50 hover:bg-sky-100', swatch: 'bg-sky-400' },
} as const

export type TileColor = keyof typeof TILE_COLORS
export const TILE_COLOR_KEYS = Object.keys(TILE_COLORS) as TileColor[]

export const isTileColor = (value: unknown): value is TileColor => typeof value === 'string' && value in TILE_COLORS

/** Each artist's colour: handed out in the order given (by name), so the first eight artists all differ. */
export function artistColors(artistIds: string[]): Map<string, TileColor> {
  return new Map(artistIds.map((id, index) => [id, TILE_COLOR_KEYS[index % TILE_COLOR_KEYS.length]]))
}

/** A book's tile colour: its own if one was picked, otherwise its artist's. */
export const tileColorOf = (book: { tileColor?: string; creatorPartnerId: string }, byArtist: Map<string, TileColor>): TileColor =>
  isTileColor(book.tileColor) ? book.tileColor : byArtist.get(book.creatorPartnerId) ?? 'teal'

/** Amounts a customer is likely to hand over: the bill rounded up to the next ₹50, ₹100, ₹500 and ₹2000 (first three). */
export function quickCashAmounts(duePaise: number): number[] {
  if (duePaise <= 0) return []
  const amounts = [50, 100, 500, 2000].map((rupees) => Math.ceil(duePaise / (rupees * 100)) * rupees * 100).filter((amount) => amount > duePaise)
  return [...new Set(amounts)].slice(0, 3)
}
