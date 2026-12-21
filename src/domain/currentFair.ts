import type { EntityEnvelope } from '../types/domain'

type Fair = Extract<EntityEnvelope, { type: 'Fair' }>
const KEY = 'onlycartoons.currentFair'

/** The fair last picked on any screen, so the next screen opens on it. */
export function rememberedFair(): string {
  try { return localStorage.getItem(KEY) ?? '' } catch { return '' }
}

export function rememberFair(fairId: string) {
  try { if (fairId) localStorage.setItem(KEY, fairId) } catch { /* Not kept: screens fall back to the open fair. */ }
}

/** The fair a screen opens on: the remembered one if it is still open, else the open fair that started last. */
export function defaultFair(fairs: Pick<Fair, 'id' | 'status' | 'startDate'>[], remembered = rememberedFair()): string {
  const open = fairs.filter((fair) => fair.status === 'active')
  if (open.some((fair) => fair.id === remembered)) return remembered
  return [...open].sort((a, b) => b.startDate.localeCompare(a.startDate))[0]?.id ?? ''
}

const bookKey = (fairId: string) => `onlycartoons.billBook.${fairId}`

/** The bill book last chosen in Sales for this fair, so the till reopens on it (and on its next number). */
export function rememberedBillBook(fairId: string): string {
  try { return fairId ? localStorage.getItem(bookKey(fairId)) ?? '' : '' } catch { return '' }
}

export function rememberBillBook(fairId: string, code: string) {
  try { if (fairId && code) localStorage.setItem(bookKey(fairId), code) } catch { /* Not kept: the till opens on the fair's first bill book. */ }
}
