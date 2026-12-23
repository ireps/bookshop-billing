import { rememberFair } from '../domain/currentFair'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { repository } from '../db/localRepository'
import { FairService } from '../services/masterData'
import { SalesService } from '../services/transactions'
import { Button } from '../components/ui/button'
import { cn } from '../lib/utils'
import Toast from '../components/Toast'
import { Alert, AlertDescription } from '../components/ui/alert'
import VoidBillDialog from '../components/VoidBillDialog'
import { FlagBillDialog, type ReviewKind } from '../components/ReviewDialogs'
import BillPanel from './sales/BillPanel'
import Catalog from './sales/Catalog'
import NewBillBookForm from './sales/NewBillBookForm'
import RecentBills from './sales/RecentBills'
import BillViewDialog from './sales/BillViewDialog'
import { loadDraft } from './sales/draftStore'
import { useAppStore } from '../stores/appStore'
import ParkedBills, { DiscardParkedDialog, ParkDialog } from './sales/ParkedBills'
import { SaleDetails, SalePageHeader } from './sales/SaleHeader'
import { money, type ParkedBill, type SalesBill } from './sales/types'
import { useSaleDraft } from './sales/useSaleDraft'
import { useSalesData } from './sales/useSalesData'

export default function Sales() {
  const [fairChoice, setFairChoiceState] = useState<string | undefined>()
  // A fair picked here is remembered for the next visit and for the other screens.
  const setFairChoice = useCallback((fairId: string) => { rememberFair(fairId); setFairChoiceState(fairId) }, [])
  const data = useSalesData(fairChoice)
  const openFairIds = useMemo(() => new Set(data.fairOptions.filter((fair) => fair.status === 'active').map((fair) => fair.id)), [data.fairOptions])
  const { fairId, activeFair, billBooks } = data
  const draft = useSaleDraft({ fairId, setFairChoice, billBooks, stock: data.stock, suppliesById: data.suppliesById, comboPacks: data.packs, openFairIds })
  // On narrow screens the bill is a sheet opened from the bottom bar; beside the books it is always shown.
  const [billOpen, setBillOpen] = useState(false)
  const [creatingBillBook, setCreatingBillBook] = useState(false)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [voidingBill, setVoidingBill] = useState<SalesBill>()
  const [flagging, setFlagging] = useState<{ bill: SalesBill; kind: ReviewKind }>()
  const [viewing, setViewing] = useState<SalesBill>()
  const [voiding, setVoiding] = useState(false)
  const [parking, setParking] = useState(false)
  const [discarding, setDiscarding] = useState<ParkedBill>()
  const dismissMessage = useCallback(() => setMessage(''), [])
  const dismissError = useCallback(() => setError(''), [])

  const { reset, editBill, setBillNumber } = draft

  const startNewBill = useCallback(() => {
    reset()
    setError(''); setBillOpen(false)
  }, [reset])

  const lastBill = useMemo(() => data.fairBills.filter((bill) => bill.status === 'posted')
    .reduce<SalesBill | undefined>((latest, bill) => !latest || bill.enteredAt > latest.enteredAt ? bill : latest, undefined), [data.fairBills])

  const createBillBook = useCallback(async (rawCode: string) => {
    const code = rawCode.trim()
    if (!activeFair) { setError('Select a fair before creating a bill book'); return false }
    if (!code) { setError('Enter a name for the new bill book'); return false }
    if (billBooks.some((existing) => existing.toLowerCase() === code.toLowerCase())) { setError('That bill book already exists'); return false }
    try {
      const updated = { ...activeFair, billBooks: [...billBooks, code] }
      await new FairService(repository).update(updated)
      data.patchFair(updated)
      draft.setBillBook(code)
      setCreatingBillBook(false)
      setMessage(`Bill book ${code} created.`)
      setError('')
      return true
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Bill book could not be created')
      return false
    }
  }, [activeFair, billBooks, data, draft])

  const startEdit = useCallback(async (bill: SalesBill) => {
    await editBill(bill)
    setError(''); setBillOpen(true)
  }, [editBill])

  // Bills → Edit: open that bill here for editing, unless an unsaved bill would be thrown away.
  const billToEdit = useAppStore((state) => state.billToEdit)
  const clearBillToEdit = useAppStore((state) => state.clearBillToEdit)
  const booksLoaded = data.suppliesById.size > 0
  useEffect(() => {
    if (!billToEdit || !booksLoaded) return
    clearBillToEdit()
    void repository.getAll('SalesBill').then((all) => {
      const bill = all.find((item): item is SalesBill => item.type === 'SalesBill' && item.id === billToEdit)
      if (!bill) { setError('That bill no longer exists.'); return }
      if (loadDraft()) { setError(`Save or clear the bill you were making, then edit bill ${bill.billBookCode} · ${bill.billNumber} from Recent bills.`); return }
      void startEdit(bill)
    })
  }, [billToEdit, booksLoaded, clearBillToEdit, startEdit])

  async function save() {
    if (savingRef.current) return
    setError(''); setMessage('')
    if (!fairId) return setError('Select an active fair')
    savingRef.current = true
    setSaving(true)
    try {
      const { combo, customComboAllocation, paymentMode, editingBillId } = draft
      const bill = await new SalesService(repository).saveSale({
        fairId, billBookCode: draft.billBook, billNumber: draft.billNumber, businessDate: draft.date,
        packs: draft.packs.map(({ pack, quantity, pricePaise }) => ({ comboPackId: pack.id, quantity, ...(pricePaise !== undefined ? { pricePaise } : {}) })),
        lines: draft.lines.map((line) => ({
          bookSupplyId: line.supply.id,
          quantity: line.quantity,
          mrpUnitPaise: line.mrpUnitPaise,
          saleUnitPaise: line.saleUnitPaise,
          bundleShareBps: combo !== '' && customComboAllocation ? line.bundleShareBps : undefined,
          noBillDiscount: combo === '' && line.noDiscount ? true : undefined,
          bookId: line.supply.bookId,
          creatorPartnerId: data.booksById.get(line.supply.bookId)?.creatorPartnerId ?? '',
          settlementPartnerId: line.supply.settlementPartnerId,
        })),
        comboPricePaise: combo !== '' ? Math.round(Number(combo) * 100) : undefined,
        billDiscountPaise: draft.discountPaise > 0 ? draft.discountPaise : undefined,
        paymentMode,
        cashPaise: paymentMode === 'split' ? Math.round(Number(draft.cash) * 100) : undefined,
        onlinePaise: paymentMode === 'split' ? Math.round(Number(draft.online) * 100) : undefined,
        shortPaidPaise: draft.paidShort ? draft.shortPaise : undefined,
        overPaidPaise: draft.paidMore ? draft.extraPaise : undefined,
        onlineReference: draft.onlineReference,
        editingBillId,
        correctionReason: editingBillId ? draft.correctionReason : undefined,
        parkedBillId: draft.parkedBillId,
      })
      // Save & next bill: keep the fair, bill book and date (or go back to where the cashier was before editing
      // an old bill), clear the cart and move to the next bill number.
      const next = draft.beforeEdit ?? { fairId, billBook: draft.billBook, date: draft.date }
      startNewBill()
      const savedText = `Bill ${bill.billNumber} ${editingBillId ? 'updated' : 'saved'}.`
      setMessage(savedText)
      try {
        const nextNumber = await new SalesService(repository).nextBillNumber(next.fairId, next.billBook)
        setBillNumber(String(nextNumber))
        setMessage(`${savedText} Next: bill ${next.billBook} · ${nextNumber}.`)
        await data.reload()
      } catch {
        setError(`${savedText} The screen could not refresh; check the bill number before the next sale.`)
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Bill not saved')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  async function voidBill(reason: string) {
    if (!voidingBill || voiding) return
    setError(''); setMessage('')
    setVoiding(true)
    try {
      await new SalesService(repository).voidSale(voidingBill.id, reason)
      setMessage(`Bill voided: ${voidingBill.billBookCode} · ${voidingBill.billNumber}. Stock and partner earnings were reversed.`)
      setVoidingBill(undefined)
      await data.reload()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Bill could not be voided')
    } finally {
      setVoiding(false)
    }
  }

  async function flagBill(note: string, kind: ReviewKind) {
    if (!flagging || voiding) return
    const flaggingBill = flagging.bill
    setError(''); setMessage('')
    setVoiding(true)
    try {
      await new SalesService(repository).flagForReview(flaggingBill.id, note, kind)
      setMessage(`Bill ${flaggingBill.billBookCode} · ${flaggingBill.billNumber} ${kind === 'pending' ? 'marked pending' : 'flagged for review'}.`)
      setFlagging(undefined)
      await data.reload()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Bill could not be flagged')
    } finally {
      setVoiding(false)
    }
  }

  async function park(note: string) {
    if (voiding || !fairId) return
    setError(''); setMessage('')
    setVoiding(true)
    const label = `${draft.billBook} · ${draft.billNumber}`
    const next = draft.beforeEdit ?? { fairId, billBook: draft.billBook, date: draft.date }
    try {
      await new SalesService(repository).parkBill({
        fairId, billBookCode: draft.billBook, billNumber: draft.billNumber, businessDate: draft.date, note,
        draft: draft.toParkedDraft(), parkedBillId: draft.parkedBillId,
      })
      setParking(false)
      startNewBill()
      const nextNumber = await new SalesService(repository).nextBillNumber(next.fairId, next.billBook)
      setBillNumber(String(nextNumber))
      setMessage(`Bill ${label} parked. Next: bill ${next.billBook} · ${nextNumber}.`)
      await data.reload()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Bill could not be parked')
    } finally {
      setVoiding(false)
    }
  }

  function resume(parked: ParkedBill) {
    setError(''); setMessage('')
    const fair = data.fairOptions.find((item) => item.id === parked.fairId && item.status === 'active')
    if (!fair) return setError('This parked bill’s fair is closed, so it can’t be saved. Discard it, or set the fair back to Active in Settings → Fairs.')
    const books = fair.billBooks?.length ? fair.billBooks : ['A']
    if (!books.includes(parked.billBookCode)) return setError(`Bill book ${parked.billBookCode} no longer exists at ${fair.name}, so this bill can’t be saved under its number. Discard it, or add the bill book back.`)
    if (draft.editingBillId) return setError('Finish or cancel the bill you are editing first.')
    const dropped = draft.resumeParked(parked)
    if (dropped) setMessage(`Some books on bill ${parked.billBookCode} · ${parked.billNumber} are no longer for sale, so they were left out.`)
    setBillOpen(true)
  }

  async function discard(reason: string) {
    if (!discarding || voiding) return
    setError(''); setMessage('')
    setVoiding(true)
    try {
      await new SalesService(repository).discardParked(discarding.id, reason)
      if (draft.parkedBillId === discarding.id) startNewBill()
      setMessage(`Parked bill ${discarding.billBookCode} · ${discarding.billNumber} discarded. Its number stays unused.`)
      setDiscarding(undefined)
      await data.reload()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Parked bill could not be discarded')
    } finally {
      setVoiding(false)
    }
  }

  const hasItems = draft.lines.length > 0 || draft.packs.length > 0

  return <>
    <SalePageHeader
      editingBillId={draft.editingBillId} billNumber={draft.billNumber} canCreateBillBook={Boolean(activeFair)}
      onNewBill={startNewBill}
      onToggleBillBookForm={() => { setCreatingBillBook((current) => !current); setError('') }}
    />
    <Toast message={message} error={error} onDismissMessage={dismissMessage} onDismissError={dismissError} />
    {voidingBill && <VoidBillDialog billLabel={`${voidingBill.billBookCode} · ${voidingBill.billNumber}`} busy={voiding} onConfirm={(reason) => void voidBill(reason)} onCancel={() => setVoidingBill(undefined)} />}
    {viewing && <BillViewDialog key={viewing.id} bill={viewing} editBlocked={hasItems && !draft.editingBillId} onClose={() => setViewing(undefined)} onEdit={() => { const bill = viewing; setViewing(undefined); void startEdit(bill) }} />}
    {flagging && <FlagBillDialog key={flagging.bill.id + flagging.kind} billLabel={`${flagging.bill.billBookCode} · ${flagging.bill.billNumber}`} initialKind={flagging.kind} busy={voiding} onConfirm={(note, kind) => void flagBill(note, kind)} onCancel={() => setFlagging(undefined)} />}
    {parking && <ParkDialog billLabel={`${draft.billBook} · ${draft.billNumber}`} busy={voiding} onConfirm={(note) => void park(note)} onCancel={() => setParking(false)} />}
    {discarding && <DiscardParkedDialog billLabel={`${discarding.billBookCode} · ${discarding.billNumber}`} busy={voiding} onConfirm={(reason) => void discard(reason)} onCancel={() => setDiscarding(undefined)} />}
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {draft.restored && <Alert variant="warning" className="flex flex-wrap items-center gap-3">
        <AlertDescription className="flex-1">The app closed before this bill was saved, so we brought back the bill you hadn’t saved. Check it and carry on.</AlertDescription>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={startNewBill}>Start over</Button>
          <Button size="sm" onClick={draft.dismissRestored}>OK</Button>
        </div>
      </Alert>}
      {creatingBillBook && <NewBillBookForm onCreate={createBillBook} onCancel={() => setCreatingBillBook(false)} />}
      {/* On the iPad the books and the bill each fill the screen and scroll on their own, so Save never scrolls away. */}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 side:grid-cols-[minmax(0,1fr)_minmax(22rem,26rem)]">
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-6 side:h-[calc(100dvh-9rem)] side:overflow-y-auto side:pr-1">
          {(draft.editingBillId || draft.parkedBillId) && <Alert className="py-3"><AlertDescription>Tap books to add them to bill {draft.billBook} · {draft.billNumber}{draft.editingBillId ? ' (editing)' : ' (parked)'}. Change copies or remove books in the bill.</AlertDescription></Alert>}
          <Catalog catalogGroups={data.catalogGroups} partnersById={data.partnersById} stock={data.stock} date={draft.date}
            usedInCart={draft.usedInCart} onAdd={draft.addLine}
            packs={data.activePacks} booksById={data.booksById} suppliesById={data.suppliesById} packAtLimit={draft.packAtLimit}
            packsInBill={(packId) => draft.packs.find((entry) => entry.pack.id === packId)?.quantity ?? 0} onAddPack={draft.addPack} sold={data.sold}
            onAddCopies={draft.addCopies} roomFor={(supplyId) => Math.max(0, draft.limitFor(supplyId) - draft.usedInCart(supplyId))} />
          <ParkedBills parked={data.parked} onResume={resume} onDiscard={setDiscarding} resumeBlocked={hasItems || Boolean(draft.editingBillId)} openId={draft.parkedBillId} />
          <RecentBills bills={data.fairBills} onOpen={setViewing} onVoid={setVoidingBill} onFlag={(bill, kind) => setFlagging({ bill, kind })} />
        </div>
        {/* Beside the books on a wide screen; a sheet over the page on narrow screens. */}
        <div className={cn(
          'side:flex side:h-[calc(100dvh-9rem)] side:flex-col',
          billOpen ? 'fixed inset-0 z-50 flex flex-col bg-background p-3 side:static side:bg-transparent side:p-0' : 'hidden',
        )}>
          {billOpen && <div className="mb-2 flex justify-end side:hidden"><Button variant="outline" onClick={() => setBillOpen(false)}>Back to books</Button></div>}
          <BillPanel draft={draft} booksById={data.booksById} suppliesById={data.suppliesById} partnersById={data.partnersById} fairId={fairId}
            saving={saving} lastBill={lastBill} onSave={() => void save()} onCancelEdit={startNewBill} onPark={() => setParking(true)} onAddBooks={() => setBillOpen(false)}
            edits={data.audits.filter((audit) => audit.entityId === draft.editingBillId && audit.operation === 'sales-bill-edited').sort((left, right) => right.createdAt.localeCompare(left.createdAt))} onEditLastBill={(bill) => void startEdit(bill)} onRepeatLastBill={(bill) => void draft.repeatBill(bill)}
            fairName={activeFair?.name ?? ''} details={<SaleDetails
        fairId={fairId} fairOptions={data.fairOptions} billBook={draft.billBook} billBooks={billBooks} billNumber={draft.billNumber} date={draft.date}
        onFairChange={draft.changeFair} onBillBookChange={draft.setBillBook} onBillNumberChange={draft.setBillNumber} onDateChange={draft.changeDate} locked={Boolean(draft.parkedBillId)}
      />} />
        </div>
      </div>
    </div>
    {!billOpen && <div className="sticky bottom-20 z-30 mt-6 side:hidden">
      <Button className="h-14 w-full justify-between px-5 text-base shadow-md" onClick={() => setBillOpen(true)}>
        <span className="grid text-left"><strong>View bill</strong><small className="text-sm font-normal opacity-90">{draft.editingBillId ? `Editing ${draft.billBook} · ${draft.billNumber} · ` : ''}{hasItems ? `${draft.receiptCount} ${draft.receiptCount === 1 ? 'book' : 'books'}` : 'Empty'}</small></span>
        <strong className="tabular-nums">{money(draft.net)}</strong>
      </Button>
    </div>}
  </>
}
