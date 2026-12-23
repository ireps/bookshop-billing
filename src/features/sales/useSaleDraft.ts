import { useCallback, useEffect, useRef, useState } from 'react'
import { clearDraft, loadDraft, saveDraft } from './draftStore'
import { repository } from '../../db/localRepository'
import { SalesService } from '../../services/transactions'
import { largestRemainderAllocation, supplyPriceAtDate } from '../../domain/pricing'
import { todayLocal } from '../../domain/dates'
import { rememberBillBook, rememberedBillBook } from '../../domain/currentFair'
import { packsOnBill } from '../../services/comboPacks'
import { money as formatPaise, packUnitPrice } from './types'
import type { BookSupply, ComboPack, DraftLine, DraftPack, ParkedBill, Payment, PaymentMode, SalesBill, SalesLine } from './types'
import type { ParkedDraft } from '../../types/domain'

interface Options {
  fairId: string
  setFairChoice: (fairId: string) => void
  billBooks: string[]
  stock: Record<string, number>
  suppliesById: Map<string, BookSupply>
  /** All saved combo packs, to bring back packs from an unsaved bill. */
  comboPacks: ComboPack[]
  /** Fairs that can take sales: an unsaved bill only brings back its fair if it is still open. */
  openFairIds: Set<string>
}

/** The bill being built: lines, combo price and allocation, payment, and whether an old bill is being edited. */
const validPrice = (text: string) => text.trim() !== '' && Number.isFinite(Number(text)) && Number(text) >= 0

export function useSaleDraft({ fairId, setFairChoice, billBooks, stock, suppliesById, comboPacks, openFairIds }: Options) {
  const openFairIdsRef = useRef(openFairIds)
  useEffect(() => { openFairIdsRef.current = openFairIds }, [openFairIds])
  // '' means none picked yet: the till uses the bill book last chosen for this fair, else the fair's first.
  const [billBookChoice, setBillBookChoice] = useState('')
  const [billNumber, setBillNumber] = useState('')
  const [date, setDate] = useState(todayLocal)
  const [lines, setLines] = useState<DraftLine[]>([])
  const [packs, setPacks] = useState<DraftPack[]>([])
  const [combo, setCombo] = useState('')
  const [customComboAllocation, setCustomComboAllocation] = useState(false)
  const [discount, setDiscount] = useState('')
  const [discountPercent, setDiscountPercent] = useState(false)
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('cash')
  const [cash, setCash] = useState('')
  const [online, setOnline] = useState('')
  const [onlineReference, setOnlineReference] = useState('')
  const [cashReceived, setCashReceived] = useState('')
  // The customer paid less than the total (a store loss); received is what they paid in cash or online mode.
  const [paidShort, setPaidShortState] = useState(false)
  const [paidMore, setPaidMoreState] = useState(false)
  // Paid less and paid more can't both be on.
  const setPaidShort = useCallback((on: boolean) => { setPaidShortState(on); if (on) setPaidMoreState(false) }, [])
  const setPaidMore = useCallback((on: boolean) => { setPaidMoreState(on); if (on) setPaidShortState(false) }, [])
  const offTotal = paidShort || paidMore
  const [received, setReceived] = useState('')
  const [editingBillId, setEditingBillId] = useState<string>()
  // A parked bill that was resumed: it keeps its own number, and saving it removes it from the parked list.
  const [parkedBillId, setParkedBillId] = useState<string>()
  const [correctionReason, setCorrectionReason] = useState('')
  const [originalQuantities, setOriginalQuantities] = useState<Record<string, number>>({})
  // Where the cashier was before editing an old bill, so finishing the edit returns there.
  const [beforeEdit, setBeforeEdit] = useState<{ fairId: string; billBook: string; date: string }>()

  /** Books and packs from a stored or parked bill that can still be sold. */
  const fromDraft = useCallback((saved: ParkedDraft, onDate: string) => ({
    keptLines: saved.lines.flatMap((line): DraftLine[] => {
      const supply = suppliesById.get(line.supplyId)
      if (!supply || supply.active === false) return []
      // Prices come from the price line as it is now (it may have changed since the bill was kept); a price typed by
      // hand on the bill stays.
      const price = supplyPriceAtDate(supply, onDate)
      const customPrice = line.customPrice ?? line.saleUnitPaise !== price.salePricePaise
      return [{ supply, quantity: line.quantity, mrpUnitPaise: price.mrpPaise, saleUnitPaise: customPrice ? line.saleUnitPaise : price.salePricePaise, bundleShareBps: line.bundleShareBps, customPrice, ...(line.noDiscount ? { noDiscount: true } : {}) }]
    }),
    keptPacks: saved.packs.flatMap((entry): DraftPack[] => {
      const pack = comboPacks.find((item) => item.id === entry.packId)
      return pack?.active ? [{ pack, quantity: entry.quantity, ...(entry.pricePaise !== undefined && entry.pricePaise !== pack.pricePaise ? { pricePaise: entry.pricePaise } : {}) }] : []
    }),
  }), [suppliesById, comboPacks])

  // An unsaved new bill is kept in the browser and brought back once the books have loaded.
  const [restored, setRestored] = useState(false)
  const restoreTried = useRef(false)
  useEffect(() => {
    if (restoreTried.current || suppliesById.size === 0) return
    restoreTried.current = true
    const saved = loadDraft()
    if (!saved) return
    const { keptLines, keptPacks } = fromDraft(saved, saved.date)
    if (keptLines.length === 0 && keptPacks.length === 0) { clearDraft(); return }
    // Applied after this render, like other loaded data. A parked bill it points to must still exist: it may have been
    // saved (the app closed before the kept bill was cleared), discarded or erased since; then it is a normal new bill.
    void (saved.parkedBillId ? repository.getAll('ParkedBill') : Promise.resolve([])).then((parkedNow) => {
      const stillParked = parkedNow.some((item) => item.id === saved.parkedBillId && item.type === 'ParkedBill' && item.billNumber === saved.billNumber)
      if (openFairIdsRef.current.has(saved.fairId)) setFairChoice(saved.fairId)
      setBillBookChoice(saved.billBook); setDate(saved.date)
      setLines(keptLines); setPacks(keptPacks); setCombo(saved.combo); setCustomComboAllocation(saved.customComboAllocation)
      setDiscount(saved.discount ?? ''); setDiscountPercent(Boolean(saved.discountPercent))
      setPaymentMode(saved.paymentMode); setCash(saved.cash); setOnline(saved.online); setOnlineReference(saved.onlineReference); setCashReceived(saved.cashReceived)
      setPaidShortState(Boolean(saved.paidShort)); setPaidMoreState(Boolean(saved.paidMore)); setReceived(saved.received ?? '')
      if (stillParked && saved.parkedBillId && saved.billNumber) { setParkedBillId(saved.parkedBillId); setBillNumber(saved.billNumber) }
      setRestored(true)
    })
  }, [suppliesById, comboPacks, setFairChoice, fromDraft])

  // The chosen bill book, or the fair's first one when the choice does not belong to this fair.
  const remembered = rememberedBillBook(fairId)
  const billBook = billBooks.includes(billBookChoice) ? billBookChoice : billBooks.includes(remembered) ? remembered : billBooks[0]
  /** The cashier picks a bill book: remembered for this fair, so the till reopens on it. */
  const chooseBillBook = useCallback((code: string) => { setBillBookChoice(code); rememberBillBook(fairId, code) }, [fairId])

  useEffect(() => {
    if (!fairId || !billBook || editingBillId || parkedBillId) return
    let cancelled = false
    void new SalesService(repository).nextBillNumber(fairId, billBook).then((next) => { if (!cancelled) setBillNumber(String(next)) })
    return () => { cancelled = true }
  }, [fairId, billBook, editingBillId, parkedBillId])

  const packBooks = packs.reduce((sum, { pack, quantity }) => sum + pack.items.length * quantity, 0)
  const packsMrp = packs.reduce((sum, { pack, quantity }) => sum + quantity * pack.items.reduce(
    (inner, item) => { const supply = suppliesById.get(item.bookSupplyId); return inner + (supply ? supplyPriceAtDate(supply, date).mrpPaise : 0) }, 0), 0)
  const packsTotal = packs.reduce((sum, entry) => sum + packUnitPrice(entry) * entry.quantity, 0)
  const gross = lines.reduce((sum, line) => sum + line.quantity * line.mrpUnitPaise, 0) + packsMrp
  const regularTotal = lines.reduce((sum, line) => sum + line.quantity * line.saleUnitPaise, 0)
  /** The books' total before any discount on the whole bill. */
  const subtotal = (combo !== '' ? Math.round(Number(combo) * 100) : regularTotal) + packsTotal
  const discountNumber = Number(discount)
  const discountValid = discount.trim() === '' || (Number.isFinite(discountNumber) && discountNumber >= 0 && (!discountPercent || discountNumber <= 100))
  // Books marked "no discount" keep their price; the discount (and a %) works on the others. With a typed combo price
  // the books share one price, so all of them take part.
  const keptOut = combo !== '' ? 0 : lines.reduce((sum, line) => sum + (line.noDiscount ? line.quantity * line.saleUnitPaise : 0), 0)
  const discountable = subtotal - keptOut
  const discountPaise = !discountValid || discount.trim() === '' ? 0 : discountPercent ? Math.round(discountable * discountNumber / 100) : Math.round(discountNumber * 100)
  const discountProblem = !discountValid ? (discountPercent ? 'Enter a percentage from 0 to 100.' : 'Enter the discount in rupees.')
    : discountPaise > subtotal ? 'The discount can’t be more than the bill total.'
    : discountPaise > discountable ? 'The discount can’t be more than the books it applies to.' : ''
  /** Shows or hides the discount on one book. */
  const toggleNoDiscount = useCallback((supplyId: string) => {
    setLines((current) => current.map((line) => line.supply.id === supplyId ? { ...line, noDiscount: !line.noDiscount } : line))
  }, [])
  const net = subtotal - (discountProblem ? 0 : discountPaise)
  const bundleShareTotalBps = lines.reduce((sum, line) => sum + line.bundleShareBps, 0)
  const receiptCount = lines.reduce((sum, line) => sum + line.quantity, 0) + packBooks
  const toPaise = (text: string) => Math.round(Number(text || 0) * 100)
  /** What the customer didn't pay, when they paid less (0 otherwise). */
  const shortPaise = !paidShort ? 0 : paymentMode === 'split' ? net - toPaise(cash) - toPaise(online) : net - toPaise(received)
  const receivedValid = paymentMode === 'split' || (received.trim() !== '' && Number.isFinite(Number(received)) && Number(received) >= 0)
  const shortProblem = !paidShort ? ''
    : !receivedValid ? 'Enter the amount received.'
    : paymentMode === 'split' && cash.trim() === '' && online.trim() === '' ? 'Enter the cash and online parts received.'
    : shortPaise <= 0 || shortPaise > net || !Number.isSafeInteger(shortPaise)
      ? (paymentMode === 'split' ? `Cash and online must add up to less than ${formatPaise(net)}.` : `The amount received must be less than ${formatPaise(net)}.`)
    : ''
  /** What the customer paid above the total, when they paid more (0 otherwise). The store keeps it. */
  const extraPaise = !paidMore ? 0 : (paymentMode === 'split' ? toPaise(cash) + toPaise(online) : toPaise(received)) - net
  const extraProblem = !paidMore ? ''
    : !receivedValid ? 'Enter the amount received.'
    : paymentMode === 'split' && cash.trim() === '' && online.trim() === '' ? 'Enter the cash and online parts received.'
    : extraPaise <= 0 || !Number.isSafeInteger(extraPaise)
      ? (paymentMode === 'split' ? `Cash and online must add up to more than ${formatPaise(net)}.` : `The amount received must be more than ${formatPaise(net)}.`)
    : ''

  const limitFor = useCallback(
    (supplyId: string) => (stock[supplyId] ?? 0) + (originalQuantities[supplyId] ?? 0),
    [stock, originalQuantities],
  )

  /** Copies of a book already in the cart, as ordinary lines and inside packs. */
  const usedInCart = useCallback((supplyId: string) =>
    (lines.find((line) => line.supply.id === supplyId)?.quantity ?? 0)
    + packs.reduce((sum, { pack, quantity }) => sum + (pack.items.some((item) => item.bookSupplyId === supplyId) ? quantity : 0), 0),
  [lines, packs])

  /** A discount left from a cart emptied by hand doesn't carry over to the next customer. */
  const startingAfresh = lines.length === 0 && packs.length === 0 && !editingBillId && !parkedBillId
  const dropStaleDiscount = useCallback(() => { if (startingAfresh) { setDiscount(''); setDiscountPercent(false) } }, [startingAfresh])

  const addLine = useCallback((supply: BookSupply) => {
    if (usedInCart(supply.id) >= limitFor(supply.id)) return
    dropStaleDiscount()
    const price = supplyPriceAtDate(supply, date)
    setLines((current) => {
      const existing = current.find((line) => line.supply.id === supply.id)
      return existing
        ? current.map((line) => line.supply.id === supply.id ? { ...line, quantity: line.quantity + 1 } : line)
        : [...current, { supply, quantity: 1, mrpUnitPaise: price.mrpPaise, saleUnitPaise: price.salePricePaise, bundleShareBps: 0 }]
    })
  }, [usedInCart, limitFor, date, dropStaleDiscount])

  /** A combo price is one price for two or more books; with fewer left it is dropped, as its field is no longer shown. */
  const dropComboIfAlone = useCallback((linesLeft: number) => {
    if (linesLeft < 2) { setCombo(''); setCustomComboAllocation(false) }
  }, [])

  const changeQuantity = useCallback((supplyId: string, delta: number) => {
    const others = usedInCart(supplyId) - (lines.find((line) => line.supply.id === supplyId)?.quantity ?? 0)
    setLines((current) => current.flatMap((line) => {
      if (line.supply.id !== supplyId) return [line]
      const quantity = line.quantity + delta
      return quantity <= 0 ? [] : quantity + others <= limitFor(supplyId) ? [{ ...line, quantity }] : [line]
    }))
    if (delta < 0 && lines.find((line) => line.supply.id === supplyId)?.quantity === 1) dropComboIfAlone(lines.length - 1)
  }, [limitFor, usedInCart, lines, dropComboIfAlone])

  /** Adds several copies of a book at once (press and hold a tile), as many as the fair has left. */
  const addCopies = useCallback((supply: BookSupply, count: number) => {
    const room = Math.max(0, limitFor(supply.id) - usedInCart(supply.id))
    const adding = Math.min(room, Math.max(0, Math.floor(count)))
    if (adding === 0) return
    dropStaleDiscount()
    const price = supplyPriceAtDate(supply, date)
    setLines((current) => {
      const existing = current.find((line) => line.supply.id === supply.id)
      return existing
        ? current.map((line) => line.supply.id === supply.id ? { ...line, quantity: line.quantity + adding } : line)
        : [...current, { supply, quantity: adding, mrpUnitPaise: price.mrpPaise, saleUnitPaise: price.salePricePaise, bundleShareBps: 0 }]
    })
  }, [usedInCart, limitFor, date, dropStaleDiscount])

  /** Starts an empty bill with the same books and packs as a saved bill, at today's prices and as far as stock allows. */
  const repeatBill = useCallback(async (bill: SalesBill) => {
    const billLines = ((await repository.getAll('SalesLine')) as SalesLine[]).filter((line) => line.billId === bill.id)
    const onBill = packsOnBill(billLines)
    const nextPacks: DraftPack[] = onBill.packs.flatMap(({ comboPackId, quantity }) => {
      const pack = comboPacks.find((item) => item.id === comboPackId && item.active)
      return pack ? [{ pack, quantity }] : []
    })
    const used = new Map<string, number>()
    for (const { pack, quantity } of nextPacks) for (const item of pack.items) used.set(item.bookSupplyId, (used.get(item.bookSupplyId) ?? 0) + quantity)
    const fits = nextPacks.every(({ pack }) => pack.items.every((item) => (used.get(item.bookSupplyId) ?? 0) <= limitFor(item.bookSupplyId)))
    if (!fits) used.clear()
    const nextLines: DraftLine[] = []
    for (const line of onBill.otherLines) {
      const supply = suppliesById.get(line.bookSupplyId)
      if (!supply || supply.active === false) continue
      const quantity = Math.min(line.quantity, limitFor(supply.id) - (used.get(supply.id) ?? 0))
      if (quantity <= 0) continue
      used.set(supply.id, (used.get(supply.id) ?? 0) + quantity)
      const price = supplyPriceAtDate(supply, date)
      nextLines.push({ supply, quantity, mrpUnitPaise: price.mrpPaise, saleUnitPaise: price.salePricePaise, bundleShareBps: 0 })
    }
    setPacks(fits ? nextPacks : [])
    setLines(nextLines)
  }, [comboPacks, suppliesById, limitFor, date])

  /** True when one more of the pack would need more copies of a book than the fair has. */
  const packAtLimit = useCallback((pack: ComboPack) => {
    return pack.items.some((item) => usedInCart(item.bookSupplyId) + 1 > limitFor(item.bookSupplyId))
  }, [usedInCart, limitFor])

  const addPack = useCallback((pack: ComboPack) => {
    if (packAtLimit(pack)) return
    dropStaleDiscount()
    // The service refuses a typed combo price together with packs, so the typed price goes.
    setCombo(''); setCustomComboAllocation(false)
    setPacks((current) => current.some((entry) => entry.pack.id === pack.id)
      ? current.map((entry) => entry.pack.id === pack.id ? { ...entry, quantity: entry.quantity + 1 } : entry)
      : [...current, { pack, quantity: 1 }])
  }, [packAtLimit, dropStaleDiscount])

  const changePackQuantity = useCallback((packId: string, delta: number) => {
    const entry = packs.find((item) => item.pack.id === packId)
    if (!entry) return
    if (delta > 0 && packAtLimit(entry.pack)) return
    setPacks((current) => current.flatMap((item) => {
      if (item.pack.id !== packId) return [item]
      const quantity = item.quantity + delta
      return quantity <= 0 ? [] : [{ ...item, quantity }]
    }))
  }, [packs, packAtLimit])

  const removeLine = useCallback((supplyId: string) => {
    setLines((current) => current.filter((line) => line.supply.id !== supplyId))
    dropComboIfAlone(lines.filter((line) => line.supply.id !== supplyId).length)
  }, [lines, dropComboIfAlone])

  const changeDate = useCallback((nextDate: string) => {
    setDate(nextDate)
    setLines((current) => current.map((line) => {
      const price = supplyPriceAtDate(line.supply, nextDate)
      return { ...line, mrpUnitPaise: price.mrpPaise, saleUnitPaise: line.customPrice ? line.saleUnitPaise : price.salePricePaise }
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
    if (offTotal) return
    setOnline((Math.max(0, net - Math.round(Number(value || 0) * 100)) / 100).toFixed(2))
  }, [net, offTotal])

  /** Changes the online amount of a split payment and moves the rest of the total to cash. */
  const changeSplitOnline = useCallback((value: string) => {
    setOnline(value)
    if (offTotal) return
    setCash((Math.max(0, net - Math.round(Number(value || 0) * 100)) / 100).toFixed(2))
  }, [net, offTotal])

  /** Sets this bill's price of one book (in rupees, as typed); the creator's part absorbs any discount. */
  const setLinePrice = useCallback((supplyId: string, text: string) => {
    const rupees = Number(text)
    const valid = validPrice(text)
    setLines((current) => current.map((line) => {
      if (line.supply.id !== supplyId) return line
      // The text stays as typed until the box is left, so it is never rewritten under the cashier's fingers.
      if (!valid) return { ...line, priceText: text }
      const saleUnitPaise = Math.round(rupees * 100)
      return { ...line, saleUnitPaise, priceText: text, customPrice: saleUnitPaise !== supplyPriceAtDate(line.supply, date).salePricePaise }
    }))
  }, [date])

  /** MRP of one pack's books on the sale date: a pack can't be sold for more. */
  const packMrp = useCallback((entry: DraftPack) => entry.pack.items.reduce((sum, item) => {
    const supply = suppliesById.get(item.bookSupplyId)
    return sum + (supply ? supplyPriceAtDate(supply, date).mrpPaise : 0)
  }, 0), [suppliesById, date])

  /** Sets this bill's price for one pack (in rupees, as typed). The saved pack keeps its own price. */
  const setPackPrice = useCallback((packId: string, text: string) => {
    setPacks((current) => current.map((entry) => {
      if (entry.pack.id !== packId) return entry
      if (!validPrice(text)) return { ...entry, priceText: text }
      const pricePaise = Math.round(Number(text) * 100)
      return pricePaise === entry.pack.pricePaise ? { pack: entry.pack, quantity: entry.quantity, priceText: text } : { ...entry, pricePaise, priceText: text }
    }))
  }, [])
  const finishPackPrice = useCallback((packId: string) => {
    setPacks((current) => current.map((entry) => entry.pack.id === packId && entry.priceText !== undefined && validPrice(entry.priceText) ? { ...entry, priceText: undefined } : entry))
  }, [])
  const resetPackPrice = useCallback((packId: string) => {
    setPacks((current) => current.map((entry) => entry.pack.id === packId ? { pack: entry.pack, quantity: entry.quantity } : entry))
  }, [])
  const packPriceProblem = useCallback((entry: DraftPack) => {
    if (entry.priceText !== undefined && !validPrice(entry.priceText)) return 'Enter the price in rupees'
    const mrp = packMrp(entry)
    if (packUnitPrice(entry) > mrp) return `Price can’t be more than the books’ MRP (₹${(mrp / 100).toFixed(2)})`
    return ''
  }, [packMrp])

  /** Tidies the price box once the cashier leaves it (a valid price is then shown as rupees and paise). */
  const finishLinePrice = useCallback((supplyId: string) => {
    setLines((current) => current.map((line) => line.supply.id === supplyId && line.priceText !== undefined && validPrice(line.priceText) ? { ...line, priceText: undefined } : line))
  }, [])

  /** Puts a book back to its list price for the sale date. */
  const resetLinePrice = useCallback((supplyId: string) => {
    setLines((current) => current.map((line) => line.supply.id === supplyId
      ? { ...line, saleUnitPaise: supplyPriceAtDate(line.supply, date).salePricePaise, priceText: undefined, customPrice: false }
      : line))
  }, [date])

  /** Why a line's price cannot be saved, if it cannot. */
  const linePriceProblem = useCallback((line: DraftLine) => {
    if (line.priceText !== undefined && !validPrice(line.priceText)) return 'Enter the price in rupees'
    if (line.saleUnitPaise > line.mrpUnitPaise) return `Price can’t be more than the MRP (₹${(line.mrpUnitPaise / 100).toFixed(2)})`
    return ''
  }, [])
  const listPrice = useCallback((line: DraftLine) => supplyPriceAtDate(line.supply, date).salePricePaise, [date])

  /** Clears the cart (and returns to where the cashier was before an edit). The bill number is filled in by the effect or the caller. */
  const reset = useCallback(() => {
    if (beforeEdit) {
      setFairChoice(beforeEdit.fairId); setBillBookChoice(beforeEdit.billBook); setDate(beforeEdit.date); setBeforeEdit(undefined)
    }
    setRestored(false); setLines([]); setPacks([]); setCombo(''); setCustomComboAllocation(false); setDiscount(''); setDiscountPercent(false); setCash(''); setOnline(''); setOnlineReference('')
    setEditingBillId(undefined); setParkedBillId(undefined); setCorrectionReason(''); setOriginalQuantities({}); setCashReceived('')
    setPaidShortState(false); setPaidMoreState(false); setReceived('')
  }, [beforeEdit, setFairChoice])

  const editBill = useCallback(async (bill: SalesBill) => {
    const [allLines, allPayments] = await Promise.all([repository.getAll('SalesLine'), repository.getAll('Payment')])
    const oldLines = (allLines as SalesLine[]).filter((line) => line.billId === bill.id)
    const payments = (allPayments as Payment[]).filter((payment) => payment.billId === bill.id)
    const paymentCash = payments.filter((payment) => payment.paymentMode === 'cash' || payment.paymentMode === 'split-cash').reduce((sum, payment) => sum + payment.amountPaise, 0)
    const paymentOnline = payments.filter((payment) => payment.paymentMode === 'online' || payment.paymentMode === 'split-online').reduce((sum, payment) => sum + payment.amountPaise, 0)
    const onBill = packsOnBill(oldLines)
    const records = new Map(((await repository.getAll('ComboPack')) as ComboPack[]).map((pack) => [pack.id, pack]))
    const nextPacks: DraftPack[] = onBill.packs.map(({ comboPackId, quantity }) => {
      // The bill keeps the price, books and shares it was sold at, so build the pack from the bill's own lines.
      const record = records.get(comboPackId)
      const packLines = oldLines.filter((line) => line.comboPackId === comboPackId)
      return {
        quantity,
        pack: {
          type: 'ComboPack' as const, id: comboPackId, name: packLines[0]?.comboPackName ?? 'Combo pack', pricePaise: packLines[0]?.comboPackPricePaise ?? 0,
          active: record?.active ?? false, updatedAt: bill.updatedAt,
          items: packLines.map((line) => ({ bookSupplyId: line.bookSupplyId, packShareBps: line.comboPackShareBps ?? 0, storeShareBps: line.storeShareBpsSnapshot })),
        },
      }
    })
    const nextLines: DraftLine[] = onBill.otherLines.flatMap((line) => {
      const supply = suppliesById.get(line.bookSupplyId)
      return supply ? [{
        supply, quantity: line.quantity, mrpUnitPaise: line.mrpUnitPaise,
        saleUnitPaise: line.saleUnitPaise ?? supply.salePricePaise ?? Math.floor(supply.mrpPaise * 0.9),
        bundleShareBps: line.bundleShareBpsSnapshot ?? 0,
        customPrice: line.saleUnitPaise !== undefined && line.saleUnitPaise !== supplyPriceAtDate(supply, bill.businessDate).salePricePaise,
        ...(line.noBillDiscount ? { noDiscount: true } : {}),
      }] : []
    })
    const originals: Record<string, number> = {}
    for (const line of oldLines) originals[line.bookSupplyId] = (originals[line.bookSupplyId] ?? 0) + line.quantity
    setOriginalQuantities(originals)
    if (!beforeEdit) setBeforeEdit({ fairId, billBook, date })
    setFairChoice(bill.fairId); setBillBookChoice(bill.billBookCode); setBillNumber(bill.billNumber); setDate(bill.businessDate)
    setLines(nextLines); setPacks(nextPacks)
    const regular = nextLines.reduce((sum, line) => sum + line.quantity * line.saleUnitPaise, 0)
    const beforeDiscount = bill.netSalePaise + (bill.billDiscountPaise ?? 0)
    const typedCombo = nextPacks.length === 0 && !(regular === beforeDiscount && !bill.bundleAllocationType)
    setCombo(typedCombo ? (beforeDiscount / 100).toFixed(2) : '')
    setDiscount(bill.billDiscountPaise ? (bill.billDiscountPaise / 100).toFixed(2) : ''); setDiscountPercent(false)
    setCustomComboAllocation(typedCombo && bill.bundleAllocationType === 'custom')
    setPaymentMode(paymentCash && paymentOnline ? 'split' : paymentOnline ? 'online' : 'cash')
    setCash(paymentCash ? (paymentCash / 100).toFixed(2) : '')
    setOnline(paymentOnline ? (paymentOnline / 100).toFixed(2) : '')
    setOnlineReference(payments.find((payment) => payment.reference)?.reference ?? '')
    // A bill paid short or paid more opens with what was actually received.
    const short = paymentCash + paymentOnline < bill.netSalePaise
    const more = paymentCash + paymentOnline > bill.netSalePaise
    setPaidShortState(short); setPaidMoreState(more)
    setReceived((short || more) && !(paymentCash && paymentOnline) ? ((paymentCash + paymentOnline) / 100).toFixed(2) : '')
    setCashReceived('')
    setEditingBillId(bill.id); setParkedBillId(undefined); setCorrectionReason('')
  }, [suppliesById, beforeEdit, fairId, billBook, date, setFairChoice])

  /** Loads a parked bill into the till with its own number, fair, bill book and date. */
  const resumeParked = useCallback((parked: ParkedBill) => {
    const { keptLines, keptPacks } = fromDraft(parked.draft, parked.businessDate)
    if (!beforeEdit) setBeforeEdit({ fairId, billBook, date })
    setFairChoice(parked.fairId); setBillBookChoice(parked.billBookCode); setBillNumber(parked.billNumber); setDate(parked.businessDate)
    setLines(keptLines); setPacks(keptPacks); setCombo(parked.draft.combo); setCustomComboAllocation(parked.draft.customComboAllocation)
    setDiscount(parked.draft.discount ?? ''); setDiscountPercent(Boolean(parked.draft.discountPercent))
    setPaymentMode(parked.draft.paymentMode); setCash(parked.draft.cash); setOnline(parked.draft.online)
    setOnlineReference(parked.draft.onlineReference); setCashReceived(parked.draft.cashReceived)
    setPaidShortState(Boolean(parked.draft.paidShort)); setPaidMoreState(Boolean(parked.draft.paidMore)); setReceived(parked.draft.received ?? '')
    setParkedBillId(parked.id); setRestored(false)
    return keptLines.length < parked.draft.lines.length || keptPacks.length < parked.draft.packs.length
  }, [fromDraft, beforeEdit, fairId, billBook, date, setFairChoice])

  /** What is in the bill now, as stored for a parked bill. */
  const toParkedDraft = useCallback((): ParkedDraft => ({
    combo, customComboAllocation, paymentMode, cash, online, onlineReference, cashReceived,
    ...(discount.trim() ? { discount, discountPercent } : {}),
    ...(paidShort ? { paidShort, received } : {}),
    ...(paidMore ? { paidMore, received } : {}),
    lines: lines.map((line) => ({ supplyId: line.supply.id, quantity: line.quantity, mrpUnitPaise: line.mrpUnitPaise, saleUnitPaise: line.saleUnitPaise, bundleShareBps: line.bundleShareBps, customPrice: Boolean(line.customPrice), ...(line.noDiscount ? { noDiscount: true } : {}) })),
    packs: packs.map((entry) => ({ packId: entry.pack.id, quantity: entry.quantity, ...(entry.pricePaise !== undefined ? { pricePaise: entry.pricePaise } : {}) })),
  }), [combo, customComboAllocation, discount, discountPercent, paymentMode, cash, online, onlineReference, cashReceived, paidShort, paidMore, received, lines, packs])

  // Keep the new bill in the browser on every change; forget it once the cart is empty (saved, cleared or reset).
  useEffect(() => {
    if (!restoreTried.current || editingBillId) return
    if (lines.length === 0 && packs.length === 0) { clearDraft(); return }
    saveDraft({ fairId, billBook, date, ...toParkedDraft(), ...(parkedBillId ? { parkedBillId, billNumber } : {}) })
  }, [editingBillId, fairId, billBook, date, lines, packs, toParkedDraft, parkedBillId, billNumber])

  return {
    restored, dismissRestored: () => setRestored(false),
    billBook, setBillBook: chooseBillBook, billNumber, setBillNumber, date, changeDate, changeFair,
    lines, packs, combo, setCombo, customComboAllocation, setCustomAllocation, setLineBundleShare,
    paymentMode, setPaymentMode, cash, online, setOnline, changeSplitCash, changeSplitOnline, onlineReference, setOnlineReference,
    setLinePrice, finishLinePrice, resetLinePrice, linePriceProblem, listPrice, usedInCart,
    setPackPrice, finishPackPrice, resetPackPrice, packPriceProblem, packMrp,
    cashReceived, setCashReceived, paidShort, setPaidShort, paidMore, setPaidMore, received, setReceived, shortPaise, shortProblem, extraPaise, extraProblem, editingBillId, parkedBillId, resumeParked, toParkedDraft, correctionReason, setCorrectionReason,
    discount, setDiscount, discountPercent, setDiscountPercent, discountPaise, discountProblem, subtotal, keptOut, toggleNoDiscount,
    beforeEdit, gross, regularTotal, packsTotal, net, bundleShareTotalBps, receiptCount,
    limitFor, packAtLimit, addLine, addCopies, repeatBill, addPack, changePackQuantity, changeQuantity, removeLine, reset, editBill,
  }
}

export type SaleDraft = ReturnType<typeof useSaleDraft>
