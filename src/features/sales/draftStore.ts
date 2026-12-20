import type { ParkedDraft } from '../../types/domain'

/** An unsaved new bill, kept in the browser so closing the app or the tab does not lose it. */
export interface StoredDraft extends ParkedDraft {
  fairId: string
  billBook: string
  date: string
  /** Set when the bill was a parked one, resumed: it keeps that number. */
  parkedBillId?: string
  billNumber?: string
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
