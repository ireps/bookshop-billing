import { useCallback, useEffect, useState } from 'react'
import { repository } from '../../db/localRepository'
import { BookService, FairService, PartnerService } from '../../services/masterData'
import { InventoryService } from '../../services/transactions'
import { DEFAULT_SETTINGS, SettingsService } from '../../services/settings'
import type { EntityEnvelope } from '../../types/domain'

export type Fair = Extract<EntityEnvelope, { type: 'Fair' }>
export type Partner = Extract<EntityEnvelope, { type: 'Partner' }>
export type Book = Extract<EntityEnvelope, { type: 'Book' }>
export type Supply = Extract<EntityEnvelope, { type: 'BookSupply' }>
export type Audit = Extract<EntityEnvelope, { type: 'AuditLog' }>

export interface PartnersData {
  fairs: Fair[]
  partners: Partner[]
  books: Book[]
  supplies: Supply[]
  audits: Audit[]
  stock: Record<string, number>
  /** Set once the records have been read, so an empty list can be told apart from one still loading. */
  loaded?: boolean
}

/** Shop defaults for new forms, as the text the inputs hold (percent). */
export interface FormDefaults { discount: string; share: string }

export const INITIAL_FORM_DEFAULTS: FormDefaults = {
  discount: String(DEFAULT_SETTINGS.defaultDiscountBps / 100),
  share: String(DEFAULT_SETTINGS.defaultStoreShareBps / 100),
}

const EMPTY: PartnersData = { fairs: [], partners: [], books: [], supplies: [], audits: [], stock: {} }

/** What every tab receives: the data, a way to reload it, the search/letter filter and the Toast setters. */
export interface TabProps {
  data: PartnersData
  defaults: FormDefaults
  refresh: () => Promise<void>
  shown: (name: string, ...related: string[]) => boolean
  setMessage: (message: string) => void
  setError: (error: string) => void
}

async function loadAll(): Promise<PartnersData> {
  const [fairs, partners, catalogue, audits, stock] = await Promise.all([
    new FairService(repository).list(),
    new PartnerService(repository).list(),
    new BookService(repository).list(),
    repository.getAll('AuditLog') as Promise<Audit[]>,
    new InventoryService(repository).availableStock(),
  ])
  return { fairs, partners, books: catalogue.books, supplies: catalogue.supplies, audits, stock, loaded: true }
}

/** Loads fairs, partners, books, supplies, edit history and stock, plus the shop's default discount and share. */
export function usePartnersData() {
  const [data, setData] = useState<PartnersData>(EMPTY)
  const [defaults, setDefaults] = useState<FormDefaults>(INITIAL_FORM_DEFAULTS)
  const refresh = useCallback(async () => { setData(await loadAll()) }, [])

  useEffect(() => {
    let cancelled = false
    void loadAll().then((loaded) => { if (!cancelled) setData(loaded) })
    void new SettingsService(repository).get().then((settings) => {
      if (cancelled) return
      setDefaults({ discount: String(settings.defaultDiscountBps / 100), share: String(settings.defaultStoreShareBps / 100) })
    })
    return () => { cancelled = true }
  }, [])

  return { data, defaults, refresh }
}
