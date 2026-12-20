import type { PaymentMode } from './types'

/** An unsaved new bill, kept in the browser so closing the app or the tab does not lose it. */
export interface StoredDraft {
  fairId: string
  billBook: string
  date: string
  lines: { supplyId: string; quantity: number; mrpUnitPaise: number; saleUnitPaise: number; bundleShareBps: number; customPrice?: boolean }[]
  packs: { packId: string; quantity: number }[]
  combo: string
  customComboAllocation: boolean
  paymentMode: PaymentMode
  cash: string
  online: string
  onlineReference: string
  cashReceived: string
}

const KEY = 'onlycartoons.saleDraft'

export function loadDraft(): StoredDraft | undefined {
  try {
    const raw = localStorage.getItem(KEY)
    const parsed = raw ? JSON.parse(raw) as StoredDraft : undefined
    return parsed && Array.isArray(parsed.lines) && Array.isArray(parsed.packs) ? parsed : undefined
  } catch { return undefined }
}

export function saveDraft(draft: StoredDraft) {
  try { localStorage.setItem(KEY, JSON.stringify(draft)) } catch { /* Storage full or blocked: the bill just isn't kept. */ }
}

/** After price lines are merged, points the unsaved bill's lines at the lines they were merged into. */
export function repointDraft(replaced: Record<string, string>) {
  const draft = loadDraft()
  if (!draft || !draft.lines.some((line) => replaced[line.supplyId])) return
  saveDraft({ ...draft, lines: draft.lines.map((line) => replaced[line.supplyId] ? { ...line, supplyId: replaced[line.supplyId] } : line) })
}

export function clearDraft() {
  try { localStorage.removeItem(KEY) } catch { /* Nothing to clear. */ }
}
