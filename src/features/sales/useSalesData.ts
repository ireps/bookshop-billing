import { defaultFair } from '../../domain/currentFair'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { repository } from '../../db/localRepository'
import { stockFromMovements } from '../../services/transactions'
import { salesCatalog } from '../../domain/catalog'
import { sortByName } from '../../domain/alphabetFilter'
import type { EntityEnvelope } from '../../types/domain'
import type { AuditLog, Book, ComboPack, BookSupply, Fair, ParkedBill, Partner, SalesBill } from './types'

interface BaseData { fairs: Fair[]; books: Book[]; supplies: BookSupply[]; partners: Partner[]; audits: AuditLog[]; packs: ComboPack[] }
type Movement = Extract<EntityEnvelope, { type: 'InventoryMovement' }>
/** Copies sold per price line (sales less voids and returns), at this fair and at all fairs. */
export interface SoldCounts { fair: Record<string, number>; all: Record<string, number> }
interface FairData { fairId: string; bills: SalesBill[]; parked: ParkedBill[]; stock: Record<string, number>; sold: SoldCounts }

const emptyBase: BaseData = { fairs: [], books: [], supplies: [], partners: [], audits: [], packs: [] }
const emptyFair: FairData = { fairId: '', bills: [], parked: [], stock: {}, sold: { fair: {}, all: {} } }

async function loadBase(): Promise<BaseData> {
  const [fairs, books, supplies, partners, audits, packs] = await Promise.all([
    repository.getAll('Fair'), repository.getAll('Book'), repository.getAll('BookSupply'),
    repository.getAll('Partner'), repository.getAll('AuditLog'), repository.getAll('ComboPack'),
  ])
  return {
    fairs: fairs as Fair[], books: books as Book[], supplies: supplies as BookSupply[],
    partners: partners as Partner[], audits: audits as AuditLog[], packs: packs as ComboPack[],
  }
}

async function loadFairData(fairId: string): Promise<FairData> {
  const [bills, movements, parked] = await Promise.all([
    fairId ? repository.getByFair('SalesBill', fairId) : Promise.resolve([]),
    repository.getAll('InventoryMovement') as Promise<Movement[]>,
    fairId ? repository.getByFair('ParkedBill', fairId) : Promise.resolve([]),
  ])
  const sold: SoldCounts = { fair: {}, all: {} }
  for (const movement of movements) {
    // Sales, less customer returns and voided bills; books sent back to a supplier at fair close are not sales.
    const counts = movement.movementType === 'sale' || (movement.movementType === 'return' && (movement.sourceType === 'SalesReturn' || movement.sourceType === 'SalesBillVoid'))
    if (!counts) continue
    sold.all[movement.bookSupplyId] = (sold.all[movement.bookSupplyId] ?? 0) - movement.quantityDelta
    if (movement.fairId === fairId) sold.fair[movement.bookSupplyId] = (sold.fair[movement.bookSupplyId] ?? 0) - movement.quantityDelta
  }
  return { fairId, bills: (bills as SalesBill[]).sort((a, b) => b.enteredAt.localeCompare(a.enteredAt)),
    parked: (parked as ParkedBill[]).sort((a, b) => a.billNumber.localeCompare(b.billNumber, undefined, { numeric: true })), stock: stockFromMovements(movements, fairId || undefined), sold }
}

/**
 * Everything the sale screen reads from the database. fairChoice is the fair the cashier picked; until they pick
 * one, the first active fair is used. Lookups are Maps keyed by id.
 */
export function useSalesData(fairChoice: string | undefined) {
  const [base, setBase] = useState<BaseData>(emptyBase)
  const [fairData, setFairData] = useState<FairData>(emptyFair)

  // The picked fair if it exists, else the remembered or newest open fair.
  const fairId = fairChoice && base.fairs.some((fair) => fair.id === fairChoice) ? fairChoice : defaultFair(base.fairs)
  // reload() can be called from a handler that closed over an older fair, so it reads the fair shown now.
  const fairIdRef = useRef(fairId)
  useEffect(() => { fairIdRef.current = fairId }, [fairId])

  useEffect(() => {
    let cancelled = false
    void loadBase().then((loaded) => { if (!cancelled) setBase(loaded) })
    return () => { cancelled = true }
  }, [])
  useEffect(() => {
    let cancelled = false
    void loadFairData(fairId).then((loaded) => { if (!cancelled) setFairData(loaded) })
    return () => { cancelled = true }
  }, [fairId])

  /** Reloads everything after a save or void. Rejects if the database cannot be read. */
  const reload = useCallback(async () => {
    const [nextBase, nextFair] = await Promise.all([loadBase(), loadFairData(fairIdRef.current)])
    setBase(nextBase)
    setFairData((current) => nextFair.fairId === fairIdRef.current ? nextFair : current)
  }, [])

  const patchFair = useCallback((updated: Fair) => {
    setBase((current) => ({ ...current, fairs: current.fairs.map((fair) => fair.id === updated.id ? updated : fair) }))
  }, [])

  const { fairs, books, supplies, partners, audits, packs } = base
  const activePacks = useMemo(() => sortByName(packs.filter((pack) => pack.active), (pack) => pack.name), [packs])
  const booksById = useMemo(() => new Map(books.map((book) => [book.id, book])), [books])
  const suppliesById = useMemo(() => new Map(supplies.map((supply) => [supply.id, supply])), [supplies])
  const partnersById = useMemo(() => new Map(partners.map((partner) => [partner.id, partner])), [partners])
  // Lookups (bill edits, cart lines) use every record; the catalogue only offers active, sellable ones.
  const catalogGroups = useMemo(() => salesCatalog({ partners, books, supplies }), [partners, books, supplies])
  const activeFair = useMemo(() => fairs.find((fair) => fair.id === fairId), [fairs, fairId])
  const billBooks = useMemo(() => activeFair?.billBooks?.length ? activeFair.billBooks : ['A'], [activeFair])
  // Closed fairs cannot take sales, so they are not offered (an edited bill's own fair stays listed so the form shows it).
  const fairOptions = useMemo(
    () => sortByName(fairs.filter((fair) => fair.status === 'active' || fair.id === fairId), (fair) => fair.name),
    [fairs, fairId],
  )
  // Bills and stock loaded for another fair are not shown while this fair's load is still on its way.
  const current = fairData.fairId === fairId ? fairData : emptyFair
  const fairBills = current.bills

  return {
    fairId, activeFair, billBooks, fairOptions, booksById, suppliesById, partnersById, catalogGroups,
    packs, activePacks, audits, fairBills, parked: current.parked, stock: current.stock, sold: current.sold, reload, patchFair,
  }
}
