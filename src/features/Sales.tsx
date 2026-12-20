import { rememberFair } from '../domain/currentFair'
import { useCallback, useMemo, useRef, useState } from 'react'
import { repository } from '../db/localRepository'
import { FairService } from '../services/masterData'
import { SalesService } from '../services/transactions'
import { Button } from '../components/ui/button'
import Toast from '../components/Toast'
import { Alert, AlertDescription } from '../components/ui/alert'
import VoidBillDialog from '../components/VoidBillDialog'
import Cart from './sales/Cart'
import Catalog from './sales/Catalog'
import Checkout from './sales/Checkout'
import NewBillBookForm from './sales/NewBillBookForm'
import RecentBills from './sales/RecentBills'
import { SaleDetails, SalePageHeader } from './sales/SaleHeader'
import { money, type SalesBill } from './sales/types'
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
  const [view, setView] = useState<'catalog' | 'cart'>('catalog')
  const [checkout, setCheckout] = useState(false)
  const [creatingBillBook, setCreatingBillBook] = useState(false)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [voidingBill, setVoidingBill] = useState<SalesBill>()
  const [voiding, setVoiding] = useState(false)
  const dismissMessage = useCallback(() => setMessage(''), [])
  const dismissError = useCallback(() => setError(''), [])

  const { reset, editBill, setBillNumber } = draft

  const startNewBill = useCallback(() => {
    reset()
    setCheckout(false); setError(''); setView('catalog')
  }, [reset])

  const openCart = () => {
    setView('cart'); setCheckout(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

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
    setCheckout(false); setView('cart'); setError('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [editBill])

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
        packs: draft.packs.map(({ pack, quantity }) => ({ comboPackId: pack.id, quantity })),
        lines: draft.lines.map((line) => ({
          bookSupplyId: line.supply.id,
          quantity: line.quantity,
          mrpUnitPaise: line.mrpUnitPaise,
          saleUnitPaise: line.saleUnitPaise,
          bundleShareBps: combo !== '' && customComboAllocation ? line.bundleShareBps : undefined,
          bookId: line.supply.bookId,
          creatorPartnerId: data.booksById.get(line.supply.bookId)?.creatorPartnerId ?? '',
          settlementPartnerId: line.supply.settlementPartnerId,
        })),
        comboPricePaise: combo !== '' ? draft.net : undefined,
        paymentMode,
        cashPaise: paymentMode === 'split' ? Math.round(Number(draft.cash) * 100) : undefined,
        onlinePaise: paymentMode === 'split' ? Math.round(Number(draft.online) * 100) : undefined,
        onlineReference: draft.onlineReference,
        editingBillId,
        correctionReason: editingBillId ? draft.correctionReason : undefined,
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

  return <>
    <SalePageHeader
      editingBillId={draft.editingBillId} view={view} billNumber={draft.billNumber} canCreateBillBook={Boolean(activeFair)}
      onNewBill={startNewBill}
      onToggleBillBookForm={() => { setCreatingBillBook((current) => !current); setError('') }}
    />
    <Toast message={message} error={error} onDismissMessage={dismissMessage} onDismissError={dismissError} />
    {voidingBill && <VoidBillDialog billLabel={`${voidingBill.billBookCode} · ${voidingBill.billNumber}`} busy={voiding} onConfirm={(reason) => void voidBill(reason)} onCancel={() => setVoidingBill(undefined)} />}
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
    {draft.restored && <Alert variant="warning" className="flex flex-wrap items-center gap-3">
      <AlertDescription className="flex-1">The app closed before this bill was saved, so we brought back the bill you hadn’t saved. Check it and carry on.</AlertDescription>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" onClick={startNewBill}>Start over</Button>
        <Button size="sm" onClick={draft.dismissRestored}>OK</Button>
      </div>
    </Alert>}
    {creatingBillBook && <NewBillBookForm onCreate={createBillBook} onCancel={() => setCreatingBillBook(false)} />}

    {view === 'catalog' && <>
      <SaleDetails
        fairId={fairId} fairOptions={data.fairOptions} billBook={draft.billBook} billBooks={billBooks} billNumber={draft.billNumber} date={draft.date}
        onFairChange={draft.changeFair} onBillBookChange={draft.setBillBook} onBillNumberChange={draft.setBillNumber} onDateChange={draft.changeDate}
      />
      <Catalog catalogGroups={data.catalogGroups} partnersById={data.partnersById} stock={data.stock} lines={draft.lines} date={draft.date} onAdd={draft.addLine}
        packs={data.activePacks} booksById={data.booksById} suppliesById={data.suppliesById} packAtLimit={draft.packAtLimit} onAddPack={draft.addPack} />
      <RecentBills bills={data.fairBills} audits={data.audits} onEdit={(bill) => void startEdit(bill)} onVoid={setVoidingBill} />
    </>}

    {view === 'cart' && <Cart draft={draft} booksById={data.booksById} suppliesById={data.suppliesById} fairId={fairId} onBackToCatalog={() => setView('catalog')} onCheckout={() => setCheckout(true)} />}

    {checkout && view === 'cart' && (draft.lines.length > 0 || draft.packs.length > 0) && <Checkout draft={draft} saving={saving} onBack={() => setCheckout(false)} onSave={() => void save()} />}
  </div>
    {view === 'catalog' && (draft.lines.length > 0 || draft.packs.length > 0) && <div className="sticky bottom-20 z-30 mt-6 side:bottom-4">
      <Button className="h-14 w-full justify-between px-5 text-base shadow-md" onClick={openCart}>
        <span className="grid text-left"><strong>Cart</strong><small className="text-sm font-normal opacity-90">{draft.receiptCount} {draft.receiptCount === 1 ? 'book' : 'books'} selected</small></span><strong className="tabular-nums">{money(draft.net)} · View cart →</strong>
      </Button>
    </div>}
  </>
}
