import { useCallback, useEffect, useState } from 'react'
import { repository } from '../../db/localRepository'
import { SalesService } from '../../services/transactions'
import { largestRemainderAllocation, supplyPriceAtDate } from '../../domain/pricing'
import { todayLocal } from '../../domain/dates'
import type { BookSupply, DraftLine, Payment, PaymentMode, SalesBill, SalesLine } from './types'

interface Options {
  fairId: string
  setFairChoice: (fairId: string) => void
  billBooks: string[]
  stock: Record<string, number>
  suppliesById: Map<string, BookSupply>
}

/** The bill being built: lines, combo price and allocation, payment, and whether an old bill is being edited. */
export function useSaleDraft({ fairId, setFairChoice, billBooks, stock, suppliesById }: Options) {
  const [billBookChoice, setBillBookChoice] = useState('A')
  const [billNumber, setBillNumber] = useState('')
  const [date, setDate] = useState(todayLocal)
  const [lines, setLines] = useState<DraftLine[]>([])
  const [combo, setCombo] = useState('')
  const [customComboAllocation, setCustomComboAllocation] = useState(false)
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('cash')
  const [cash, setCash] = useState('')
  const [online, setOnline] = useState('')
  const [onlineReference, setOnlineReference] = useState('')
  const [cashReceived, setCashReceived] = useState('')
  const [editingBillId, setEditingBillId] = useState<string>()
  const [correctionReason, setCorrectionReason] = useState('')
  const [originalQuantities, setOriginalQuantities] = useState<Record<string, number>>({})
  // Where the cashier was before editing an old bill, so finishing the edit returns there.
  const [beforeEdit, setBeforeEdit] = useState<{ fairId: string; billBook: string; date: string }>()

  // The chosen bill book, or the fair's first one when the choice does not belong to this fair.
  const billBook = billBooks.includes(billBookChoice) ? billBookChoice : billBooks[0]

  useEffect(() => {
    if (!fairId || !billBook || editingBillId) return
    let cancelled = false
    void new SalesService(repository).nextBillNumber(fairId, billBook).then((next) => { if (!cancelled) setBillNumber(String(next)) })
    return () => { cancelled = true }
  }, [fairId, billBook, editingBillId])

  const gross = lines.reduce((sum, line) => sum + line.quantity * line.mrpUnitPaise, 0)
  const regularTotal = lines.reduce((sum, line) => sum + line.quantity * line.saleUnitPaise, 0)
  const net = combo !== '' ? Math.round(Number(combo) * 100) : regularTotal
  const bundleShareTotalBps = lines.reduce((sum, line) => sum + line.bundleShareBps, 0)
  const receiptCount = lines.reduce((sum, line) => sum + line.quantity, 0)

  const limitFor = useCallback(
    (supplyId: string) => (stock[supplyId] ?? 0) + (originalQuantities[supplyId] ?? 0),
    [stock, originalQuantities],
  )

  const addLine = useCallback((supply: BookSupply) => {
    const inCart = lines.find((line) => line.supply.id === supply.id)?.quantity ?? 0
    if (inCart >= limitFor(supply.id)) return
    const price = supplyPriceAtDate(supply, date)
    setLines((current) => {
      const existing = current.find((line) => line.supply.id === supply.id)
      return existing
        ? current.map((line) => line.supply.id === supply.id ? { ...line, quantity: line.quantity + 1 } : line)
        : [...current, { supply, quantity: 1, mrpUnitPaise: price.mrpPaise, saleUnitPaise: price.salePricePaise, bundleShareBps: 0 }]
    })
  }, [lines, limitFor, date])

  const changeQuantity = useCallback((supplyId: string, delta: number) => {
    setLines((current) => current.flatMap((line) => {
      if (line.supply.id !== supplyId) return [line]
      const quantity = line.quantity + delta
      return quantity <= 0 ? [] : quantity <= limitFor(supplyId) ? [{ ...line, quantity }] : [line]
    }))
  }, [limitFor])

  const removeLine = useCallback((supplyId: string) => {
    setLines((current) => current.filter((line) => line.supply.id !== supplyId))
  }, [])

  const changeDate = useCallback((nextDate: string) => {
    setDate(nextDate)
    setLines((current) => current.map((line) => {
      const price = supplyPriceAtDate(line.supply, nextDate)
      return { ...line, mrpUnitPaise: price.mrpPaise, saleUnitPaise: price.salePricePaise }
    }))
  }, [])

  const changeFair = useCallback((nextFairId: string) => {
    // Picking the fair already shown changes nothing; clearing here would leave the bill number blank for good.
    if (nextFairId === fairId) return
    setFairChoice(nextFairId)
    setBillBookChoice('')
    setBillNumber('')
  }, [fairId, setFairChoice])

  const setCustomAllocation = useCallback((enabled: boolean) => {
    setCustomComboAllocation(enabled)
    if (enabled) {
      const allocations = largestRemainderAllocation(lines.map((line) => line.quantity * line.mrpUnitPaise), 10_000)
      setLines((current) => current.map((line, index) => ({ ...line, bundleShareBps: allocations[index] })))
    }
  }, [lines])

  const setLineBundleShare = useCallback((supplyId: string, value: string) => {
    const percent = Number(value)
    const basisPoints = Number.isFinite(percent) ? Math.min(10_000, Math.max(0, Math.round(percent * 100))) : 0
    setLines((current) => current.map((line) => line.supply.id === supplyId ? { ...line, bundleShareBps: basisPoints } : line))
  }, [])

  /** Changes the cash amount of a split payment and moves the rest of the total to online. */
  const changeSplitCash = useCallback((value: string) => {
    setCash(value)
    setOnline((Math.max(0, net - Math.round(Number(value || 0) * 100)) / 100).toFixed(2))
  }, [net])

  /** Clears the cart (and returns to where the cashier was before an edit). The bill number is filled in by the effect or the caller. */
  const reset = useCallback(() => {
    if (beforeEdit) {
      setFairChoice(beforeEdit.fairId); setBillBookChoice(beforeEdit.billBook); setDate(beforeEdit.date); setBeforeEdit(undefined)
    }
    setLines([]); setCombo(''); setCustomComboAllocation(false); setCash(''); setOnline(''); setOnlineReference('')
    setEditingBillId(undefined); setCorrectionReason(''); setOriginalQuantities({}); setCashReceived('')
  }, [beforeEdit, setFairChoice])

  const editBill = useCallback(async (bill: SalesBill) => {
    const [allLines, allPayments] = await Promise.all([repository.getAll('SalesLine'), repository.getAll('Payment')])
    const oldLines = (allLines as SalesLine[]).filter((line) => line.billId === bill.id)
    const payments = (allPayments as Payment[]).filter((payment) => payment.billId === bill.id)
    const paymentCash = payments.filter((payment) => payment.paymentMode === 'cash' || payment.paymentMode === 'split-cash').reduce((sum, payment) => sum + payment.amountPaise, 0)
    const paymentOnline = payments.filter((payment) => payment.paymentMode === 'online' || payment.paymentMode === 'split-online').reduce((sum, payment) => sum + payment.amountPaise, 0)
    const nextLines: DraftLine[] = oldLines.flatMap((line) => {
      const supply = suppliesById.get(line.bookSupplyId)
      return supply ? [{
        supply, quantity: line.quantity, mrpUnitPaise: line.mrpUnitPaise,
        saleUnitPaise: line.saleUnitPaise ?? supply.salePricePaise ?? Math.floor(supply.mrpPaise * 0.9),
        bundleShareBps: line.bundleShareBpsSnapshot ?? 0,
      }] : []
    })
    setOriginalQuantities(Object.fromEntries(oldLines.map((line) => [line.bookSupplyId, line.quantity])))
    if (!beforeEdit) setBeforeEdit({ fairId, billBook, date })
    setFairChoice(bill.fairId); setBillBookChoice(bill.billBookCode); setBillNumber(bill.billNumber); setDate(bill.businessDate)
    setLines(nextLines)
    const regular = nextLines.reduce((sum, line) => sum + line.quantity * line.saleUnitPaise, 0)
    setCombo(regular === bill.netSalePaise && !bill.bundleAllocationType ? '' : (bill.netSalePaise / 100).toFixed(2))
    setCustomComboAllocation(bill.bundleAllocationType === 'custom')
    setPaymentMode(paymentCash && paymentOnline ? 'split' : paymentOnline ? 'online' : 'cash')
    setCash(paymentCash ? (paymentCash / 100).toFixed(2) : '')
    setOnline(paymentOnline ? (paymentOnline / 100).toFixed(2) : '')
    setOnlineReference(payments.find((payment) => payment.reference)?.reference ?? '')
    setEditingBillId(bill.id); setCorrectionReason('')
  }, [suppliesById, beforeEdit, fairId, billBook, date, setFairChoice])

  return {
    billBook, setBillBook: setBillBookChoice, billNumber, setBillNumber, date, changeDate, changeFair,
    lines, combo, setCombo, customComboAllocation, setCustomAllocation, setLineBundleShare,
    paymentMode, setPaymentMode, cash, online, setOnline, changeSplitCash, onlineReference, setOnlineReference,
    cashReceived, setCashReceived, editingBillId, correctionReason, setCorrectionReason,
    beforeEdit, gross, regularTotal, net, bundleShareTotalBps, receiptCount,
    limitFor, addLine, changeQuantity, removeLine, reset, editBill,
  }
}

export type SaleDraft = ReturnType<typeof useSaleDraft>
