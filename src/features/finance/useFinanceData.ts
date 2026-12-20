import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { repository } from '../../db/localRepository'
import { FinancialService, ReportingService } from '../../services/finance'
import type { EntityEnvelope } from '../../types/domain'
import type { Rec } from './shared'

async function loadType<K extends EntityEnvelope['type']>(type: K) {
  return (await repository.getAll(type)) as Rec<K>[]
}

const EMPTY_SPLIT = { sharedProfitPaise: 0, members: [] as { partnerId: string; name: string; ownSalesPaise: number; profitSharePaise: number; totalPaise: number }[] }
const EMPTY_SUMMARY = { billCount: 0, refundsPaise: 0, grossMrpPaise: 0, netSalePaise: 0, partnerEarningsPaise: 0, storeRetainedPaise: 0, discountShortfallPaise: 0, overheadPaise: 0, shortPaidPaise: 0, operatingResultPaise: 0 }

async function loadAll(fairId: string) {
  const fair = fairId || undefined
  const financial = new FinancialService(repository)
  const [fairs, partners, books, expenses, settlements, dailyClosings, fairClosings, inventoryMovements, auditLogs, supplies, stockRemaining, balances, summary, profitSplit] = await Promise.all([
    loadType('Fair'), loadType('Partner'), loadType('Book'), loadType('Expense'), loadType('PartnerSettlement'),
    loadType('DailyClosing'), loadType('FairClosing'), loadType('InventoryMovement'), loadType('AuditLog'), loadType('BookSupply'),
    new ReportingService(repository).stockRemaining(fair), financial.partnerBalances(fair), financial.salesSummary(fair), financial.profitSplit(fair),
  ])
  return { fairs, partners, books, expenses, settlements, dailyClosings, fairClosings, inventoryMovements, auditLogs, supplies, stockRemaining, balances, summary, profitSplit }
}

export type FinanceRecords = Awaited<ReturnType<typeof loadAll>>

const EMPTY: FinanceRecords = {
  fairs: [], partners: [], books: [], expenses: [], settlements: [], dailyClosings: [], fairClosings: [],
  inventoryMovements: [], auditLogs: [], supplies: [], stockRemaining: {}, balances: {}, summary: EMPTY_SUMMARY, profitSplit: EMPTY_SPLIT,
}

/** Loads the Finance records by type for the chosen fair, and reloads on demand after a save. */
export function useFinanceData(fairId: string) {
  const [data, setData] = useState(EMPTY)

  useEffect(() => {
    let cancelled = false
    void loadAll(fairId).then((next) => { if (!cancelled) setData(next) })
    return () => { cancelled = true }
  }, [fairId])

  // A refresh started before the fair filter changed must not overwrite the newer fair's figures.
  const fairIdRef = useRef(fairId)
  useEffect(() => { fairIdRef.current = fairId }, [fairId])
  const refresh = useCallback(async () => {
    const requested = fairIdRef.current
    const next = await loadAll(requested)
    if (requested === fairIdRef.current) setData(next)
  }, [])

  const fairNames = useMemo(() => new Map(data.fairs.map((fair) => [fair.id, fair.name])), [data.fairs])
  const partnerNames = useMemo(() => new Map(data.partners.map((partner) => [partner.id, partner.name])), [data.partners])
  const bookTitles = useMemo(() => new Map(data.books.map((book) => [book.id, book.title])), [data.books])

  return { ...data, fairNames, partnerNames, bookTitles, refresh }
}

export type FinanceData = ReturnType<typeof useFinanceData>
