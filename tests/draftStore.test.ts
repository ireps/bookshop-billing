import { beforeEach, describe, expect, it } from 'vitest'
import { loadDraft, repointDraft, saveDraft, type StoredDraft } from '../src/features/sales/draftStore'

const store = new Map<string, string>()
globalThis.localStorage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value) }, removeItem: (key: string) => { store.delete(key) } } as Storage

const draft: StoredDraft = {
  fairId: 'fair', billBook: 'A', date: '2026-12-20', packs: [], combo: '', customComboAllocation: false,
  paymentMode: 'cash', cash: '', online: '', onlineReference: '', cashReceived: '',
  lines: [{ supplyId: 'old', quantity: 2, mrpUnitPaise: 100, saleUnitPaise: 90, bundleShareBps: 0 }, { supplyId: 'other', quantity: 1, mrpUnitPaise: 100, saleUnitPaise: 90, bundleShareBps: 0 }],
}

describe('unsaved bill after price lines are merged', () => {
  beforeEach(() => store.clear())

  it('points its lines at the kept price line', () => {
    saveDraft(draft)
    repointDraft({ old: 'kept' })
    expect(loadDraft()?.lines.map((line) => line.supplyId)).toEqual(['kept', 'other'])
  })

  it('does nothing without a draft or without merges', () => {
    repointDraft({ old: 'kept' })
    expect(loadDraft()).toBeUndefined()
    saveDraft(draft)
    repointDraft({})
    expect(loadDraft()).toEqual(draft)
  })
})
