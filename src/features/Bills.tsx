import { useCallback, useEffect, useMemo, useState } from 'react'
import { useCameBack, useSessionState } from '../lib/useSessionState'
import { BookLink, PartnerLink } from '../components/EntityLinks'
import { repository } from '../db/localRepository'
import { SalesService, type BillDetail } from '../services/transactions'
import { filterBills } from '../domain/billSearch'
import { sortByName } from '../domain/alphabetFilter'
import { todayLocal } from '../domain/dates'
import type { EntityEnvelope } from '../types/domain'
import Toast from '../components/Toast'
import VoidBillDialog from '../components/VoidBillDialog'
import { ShortPaymentDialog } from '../components/ShortPaymentDialog'
import { ChangeDateDialog } from '../components/ChangeDateDialog'
import { Dialog } from '../components/Dialog'
import { FlagBillDialog, REVIEW_TEXT, ReviewBadge, ReviewedDialog, type ReviewKind } from '../components/ReviewDialogs'
import { useAppStore } from '../stores/appStore'
import { Flag } from 'lucide-react'
import DeleteButton from '../components/DeleteButton'
import PageHeader from '../components/PageHeader'
import Field, { FormGrid } from '../components/Field'
import { Button } from '../components/ui/button'
import { Alert } from '../components/ui/alert'
import { StatusBadge } from '../components/ui/badge'
import { Card, CardFooter, CardHeader, CardTitle } from '../components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table'

type Bill = Extract<EntityEnvelope, { type: 'SalesBill' }>
type Fair = Extract<EntityEnvelope, { type: 'Fair' }>

const SHOWN = 50
const money = (paise: number) => `₹${(paise / 100).toFixed(2)}`
const billLabel = (bill: Bill) => `${bill.billBookCode} · ${bill.billNumber}`
const historyLabel: Record<string, string> = { posted: 'Saved', 'sales-bill-edited': 'Edited', void: 'Voided', 'sales-return': 'Books returned', 'review-flagged': 'Flagged for review', reviewed: 'Reviewed', 'marked-pending': 'Marked pending', completed: 'Completed', 'short-payment': 'Recorded short payment' }

const sales = new SalesService(repository)

/** A refund goes back the way the bill was paid: cash if any of it was cash. */
const refundModeFor = (detail: BillDetail): 'cash' | 'online' =>
  detail.payments.some((payment) => payment.paymentMode === 'cash' || payment.paymentMode === 'split-cash') ? 'cash' : 'online'

export default function Bills() {
  const [fairs, setFairs] = useState<Fair[]>([])
  const [bills, setBills] = useState<Bill[]>([])
  // Filters and the open bill come back after Back from a book's or partner's page.
  const cameBack = useCameBack()
  const [fairId, setFairId] = useSessionState('bills.fair', '', cameBack)
  const [date, setDate] = useSessionState('bills.date', '', cameBack)
  const [number, setNumber] = useSessionState('bills.number', '', cameBack)
  const [openBillId, setOpenBillId] = useSessionState('bills.open', '', cameBack)
  const [detail, setDetail] = useState<BillDetail>()
  const [returning, setReturning] = useState(false)
  const [returnQuantities, setReturnQuantities] = useState<Record<string, string>>({})
  const [refundMode, setRefundMode] = useState<'cash' | 'online'>('cash')
  const [returnDate, setReturnDate] = useState(todayLocal)
  const [returnReason, setReturnReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [voiding, setVoiding] = useState(false)
  const [reviewDialog, setReviewDialog] = useState<'flag' | 'reviewed'>()
  const [recordingShort, setRecordingShort] = useState(false)
  const [shortOnly, setShortOnly] = useSessionState('bills.short', false, cameBack)
  // Select mode: tick bills to change their date together.
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [changingDate, setChangingDate] = useState(false)
  // After a date change that left bills out: what happened and why, kept on screen until closed.
  const [dateResult, setDateResult] = useState<{ title: string; summary: string; skipped: { label: string; why: string }[] }>()
  const [changingPayment, setChangingPayment] = useState(false)
  const openBillForEdit = useAppStore((state) => state.openBillForEdit)
  // Home's "bills to review" button opens this screen on flagged bills; the request is read once.
  const [flaggedOnly, setFlaggedOnly] = useSessionState('bills.flagged', () => useAppStore.getState().billsFlaggedOnly, cameBack)
  useEffect(() => { useAppStore.getState().clearBillsFlaggedOnly() }, [])
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const dismissMessage = useCallback(() => setMessage(''), [])
  const dismissError = useCallback(() => setError(''), [])

  const load = useCallback(() => Promise.all([
    repository.getAll('Fair') as Promise<Fair[]>,
    repository.getAll('SalesBill') as Promise<Bill[]>,
    repository.getAll('SalesLine') as Promise<Extract<EntityEnvelope, { type: 'SalesLine' }>[]>,
    repository.getAll('Book') as Promise<Extract<EntityEnvelope, { type: 'Book' }>[]>,
    repository.getAll('Partner') as Promise<Extract<EntityEnvelope, { type: 'Partner' }>[]>,
  ]), [])
  const [catalog, setCatalog] = useState<{ lines: Extract<EntityEnvelope, { type: 'SalesLine' }>[]; books: Extract<EntityEnvelope, { type: 'Book' }>[]; partners: Extract<EntityEnvelope, { type: 'Partner' }>[] }>({ lines: [], books: [], partners: [] })
  const apply = useCallback(([nextFairs, nextBills, lines, books, partners]: Awaited<ReturnType<typeof load>>) => {
    setFairs(nextFairs)
    setBills(nextBills)
    setCatalog({ lines, books, partners })
  }, [])
  const refresh = async () => apply(await load())
  useEffect(() => {
    let cancelled = false
    void load().then((loaded) => { if (!cancelled) apply(loaded) })
    return () => { cancelled = true }
  }, [load, apply])
  const [creatorId, setCreatorId] = useSessionState('bills.creator', '', cameBack)
  const [bookId, setBookId] = useSessionState('bills.book', '', cameBack)
  const linesByBill = useMemo(() => {
    const map = new Map<string, Extract<EntityEnvelope, { type: 'SalesLine' }>[]>()
    for (const line of catalog.lines) map.set(line.billId, [...(map.get(line.billId) ?? []), line])
    return map
  }, [catalog.lines])
  // Creators who have books (publishers included, as they create books too); books narrow to the chosen creator.
  const creatorChoices = useMemo(() => sortByName(catalog.partners.filter((partner) => catalog.books.some((book) => book.creatorPartnerId === partner.id)), (partner) => partner.name), [catalog])
  const bookChoices = useMemo(() => sortByName(catalog.books.filter((book) => !creatorId || book.creatorPartnerId === creatorId), (book) => book.title), [catalog.books, creatorId])
  function chooseCreator(next: string) {
    setCreatorId(next)
    if (next && bookId && catalog.books.find((book) => book.id === bookId)?.creatorPartnerId !== next) setBookId('')
  }

  const fairName = (id: string) => fairs.find((fair) => fair.id === id)?.name ?? 'Unknown fair'
  const results = filterBills(bills, { fairId: fairId || undefined, date: date || undefined, number, flagged: flaggedOnly, shortOnly, creatorId: creatorId || undefined, bookId: bookId || undefined }, linesByBill)
  // With a creator or book chosen: how many copies of theirs (or of that book) the shown bills sold, and for how much.
  const matchSummary = (() => {
    if (!creatorId && !bookId) return ''
    const matching = results.filter((bill) => bill.status === 'posted').flatMap((bill) => (linesByBill.get(bill.id) ?? [])
      .filter((line) => (!creatorId || line.creatorPartnerId === creatorId) && (!bookId || line.bookId === bookId)))
    const copies = matching.reduce((sum, line) => sum + line.quantity, 0)
    const amount = matching.reduce((sum, line) => sum + line.netSellingAmountPaise, 0)
    const what = bookId ? catalog.books.find((book) => book.id === bookId)?.title ?? 'this book' : `${catalog.partners.find((partner) => partner.id === creatorId)?.name ?? 'this creator'}’s books`
    const count = results.length
    return `${count} ${count === 1 ? 'bill' : 'bills'} · ${copies} ${copies === 1 ? 'copy' : 'copies'} of ${what} · ${money(amount)}`
  })()
  const shortCount = bills.filter((bill) => (bill.shortPaidPaise ?? 0) > 0 && bill.status === 'posted').length
  const flaggedCount = bills.filter((bill) => bill.review).length

  // Back from a book's or partner's page reopens the bill the link was in.
  const [reopenBillId] = useState(() => openBillId)
  useEffect(() => {
    if (!reopenBillId) return
    let cancelled = false
    void sales.billDetail(reopenBillId).then((next) => { if (!cancelled) { setDetail(next); setRefundMode(refundModeFor(next)) } }).catch(() => { if (!cancelled) setOpenBillId('') })
    return () => { cancelled = true }
  }, [reopenBillId, setOpenBillId])

  function closeDetail() {
    setDetail(undefined)
    setOpenBillId('')
  }

  async function openDetail(billId: string) {
    setError('')
    try {
      const next = await sales.billDetail(billId)
      setDetail(next)
      setOpenBillId(billId)
      setReturning(false)
      setReturnQuantities({})
      setReturnReason('')
      setReturnDate(todayLocal())
      setRefundMode(refundModeFor(next))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Bill could not be opened')
    }
  }

  async function saveReturn() {
    if (!detail || busy) return
    setError(''); setMessage('')
    const items = Object.entries(returnQuantities)
      .filter(([, value]) => value.trim() !== '' && Number(value) !== 0)
      .map(([salesLineId, value]) => ({ salesLineId, quantity: Number(value) }))
    if (items.length === 0) return setError('Enter how many copies of each book came back')
    setBusy(true)
    try {
      const saved = await sales.returnBooks({ billId: detail.bill.id, businessDate: returnDate, items, refundMode, reason: returnReason })
      setMessage(`Return saved: refund ${money(saved.refundPaise)} in ${saved.refundMode}.`)
      await openDetail(detail.bill.id)
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Return not saved')
    } finally {
      setBusy(false)
    }
  }

  async function voidBill(reason: string) {
    if (!detail || busy) return
    setError(''); setMessage('')
    setBusy(true)
    try {
      await sales.voidSale(detail.bill.id, reason)
      setMessage(`Bill voided: ${billLabel(detail.bill)}. Stock and partner earnings were reversed.`)
      setVoiding(false)
      await openDetail(detail.bill.id)
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Bill could not be voided')
    } finally {
      setBusy(false)
    }
  }

  // Only ticked bills still shown count: a filter change hides the others, and they are left alone.
  const shownSelected = results.slice(0, SHOWN).filter((item) => selected.has(item.id))

  function toggleSelected(id: string) {
    setSelected((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next })
  }

  async function changeDates(newDate: string, reason: string) {
    if (busy) return
    setError(''); setMessage('')
    setBusy(true)
    try {
      const { changed, skipped } = await sales.changeBillDates(shownSelected.map((item) => item.id), newDate, reason)
      const moved = `${changed} ${changed === 1 ? 'bill' : 'bills'} moved to ${newDate}.`
      if (skipped.length) setDateResult({ title: 'Bills not moved', summary: `${moved} ${skipped.length} not moved:`, skipped })
      else { setDateResult(undefined); setMessage(moved) }
      setChangingDate(false); setSelected(new Set()); setSelecting(false)
      if (detail) await openDetail(detail.bill.id)
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Dates not changed')
    } finally {
      setBusy(false)
    }
  }

  async function changePayments(mode: 'cash' | 'online') {
    if (busy) return
    setError(''); setMessage('')
    setBusy(true)
    try {
      const { changed, skipped } = await sales.switchPaymentModes(shownSelected.map((item) => item.id), mode)
      const done = `${changed} ${changed === 1 ? 'bill' : 'bills'} changed to ${mode}.`
      if (skipped.length) setDateResult({ title: 'Bills not changed', summary: `${done} ${skipped.length} not changed:`, skipped })
      else { setDateResult(undefined); setMessage(done) }
      setChangingPayment(false); setSelected(new Set()); setSelecting(false)
      if (detail) await openDetail(detail.bill.id)
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Payments not changed')
    } finally {
      setBusy(false)
    }
  }

  async function recordShort(paise: number, reason: string) {
    if (!detail || busy) return
    setError(''); setMessage('')
    setBusy(true)
    try {
      await sales.recordShortPayment(detail.bill.id, paise, reason)
      setMessage(`Bill ${billLabel(detail.bill)}: ${money(paise)} short recorded as a store loss.`)
      setRecordingShort(false)
      await openDetail(detail.bill.id)
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Short payment not recorded')
    } finally {
      setBusy(false)
    }
  }

  async function changeReview(note: string, kind: ReviewKind = 'review') {
    if (!detail || busy || !reviewDialog) return
    setError(''); setMessage('')
    setBusy(true)
    try {
      if (reviewDialog === 'flag') await sales.flagForReview(detail.bill.id, note, kind)
      else await sales.markReviewed(detail.bill.id, note)
      setMessage(reviewDialog === 'flag' ? `Bill ${billLabel(detail.bill)} ${kind === 'pending' ? 'marked pending' : 'flagged for review'}.` : `Bill ${billLabel(detail.bill)} marked ${REVIEW_TEXT[detail.bill.review?.kind ?? 'review'].doneTitle}.`)
      setReviewDialog(undefined)
      await openDetail(detail.bill.id)
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Review flag not saved')
    } finally {
      setBusy(false)
    }
  }

  const returnable = detail?.lines.filter((item) => item.line.quantity > item.returnedQuantity) ?? []
  const canChange = detail?.bill.status === 'posted' && detail.fairOpen
  return <>
    <PageHeader title="Bills" description="Find, check and return" />
    <Toast message={message} error={error} onDismissMessage={dismissMessage} onDismissError={dismissError} />
    {voiding && detail && <VoidBillDialog billLabel={billLabel(detail.bill)} busy={busy} onConfirm={(reason) => void voidBill(reason)} onCancel={() => setVoiding(false)} />}
    {reviewDialog === 'flag' && detail && <FlagBillDialog billLabel={billLabel(detail.bill)} busy={busy} initialNote={detail.bill.review?.note} initialKind={detail.bill.review?.kind} onConfirm={(note, kind) => void changeReview(note, kind)} onCancel={() => setReviewDialog(undefined)} />}
    {changingPayment && <Dialog title={`Change the payment of ${shownSelected.length} ${shownSelected.length === 1 ? 'bill' : 'bills'}`} onClose={() => setChangingPayment(false)}
      description="Each bill is set to cash or online. Split bills, void bills and bills of closed fairs are left as they are. Saved cash checks for these days are worked out again."
      footer={<Button variant="outline" onClick={() => setChangingPayment(false)}>Cancel</Button>}>
      <div className="grid grid-cols-2 gap-3">
        <Button className="h-14 text-base" disabled={busy} onClick={() => void changePayments('cash')}>All cash</Button>
        <Button className="h-14 text-base" disabled={busy} onClick={() => void changePayments('online')}>All online</Button>
      </div>
    </Dialog>}
    {changingDate && <ChangeDateDialog count={shownSelected.length} busy={busy} onConfirm={(newDate, reason) => void changeDates(newDate, reason)} onCancel={() => setChangingDate(false)} />}
    {recordingShort && detail && <ShortPaymentDialog billLabel={billLabel(detail.bill)} busy={busy} onConfirm={(paise, reason) => void recordShort(paise, reason)} onCancel={() => setRecordingShort(false)} />}
    {reviewDialog === 'reviewed' && detail && <ReviewedDialog billLabel={billLabel(detail.bill)} kind={detail.bill.review?.kind ?? 'review'} busy={busy} onConfirm={(note) => void changeReview(note)} onCancel={() => setReviewDialog(undefined)} />}
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
    <Card>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Fair"><select value={fairId} onChange={(event) => setFairId(event.target.value)}><option value="">All fairs</option>{sortByName(fairs, (fair) => fair.name).map((fair) => <option key={fair.id} value={fair.id}>{fair.name}</option>)}</select></Field>
        <Field label="Date"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field>
        <Field label="Bill number"><input inputMode="numeric" value={number} onChange={(event) => setNumber(event.target.value)} /></Field>
        <Field label="Creator"><select value={creatorId} onChange={(event) => chooseCreator(event.target.value)}><option value="">All creators</option>{creatorChoices.map((partner) => <option key={partner.id} value={partner.id}>{partner.name}</option>)}</select></Field>
        <Field label="Book"><select value={bookId} onChange={(event) => setBookId(event.target.value)}><option value="">All books</option>{bookChoices.map((book) => <option key={book.id} value={book.id}>{book.title}</option>)}</select></Field>
      </div>
      {matchSummary && <p className="text-sm font-medium tabular-nums">{matchSummary}</p>}
      <CardFooter className="justify-start">
        <Button variant={flaggedOnly ? 'default' : 'outline'} aria-pressed={flaggedOnly} onClick={() => setFlaggedOnly((current) => !current)}><Flag aria-hidden />Flagged only ({flaggedCount})</Button>
        {(shortCount > 0 || shortOnly) && <Button variant={shortOnly ? 'default' : 'outline'} aria-pressed={shortOnly} onClick={() => setShortOnly((current) => !current)}>Paid short only ({shortCount})</Button>}
        <Button variant={selecting ? 'default' : 'outline'} aria-pressed={selecting} onClick={() => { setSelecting((current) => !current); setSelected(new Set()) }}>{selecting ? 'Done selecting' : 'Select bills'}</Button>
        {(fairId || date || number || flaggedOnly || shortOnly) && <Button variant="outline" onClick={() => { setFairId(''); setDate(''); setNumber(''); setFlaggedOnly(false); setShortOnly(false) }}>Clear filters</Button>}
      </CardFooter>
    </Card>

    {/* A bill's details open in a panel over the list, so the list stays where it was. */}
    {detail && <Dialog side title={`Bill ${billLabel(detail.bill)}`} onClose={closeDetail}
      description={<>{detail.fairName} · {detail.bill.businessDate} · <StatusBadge status={detail.bill.status === 'void' ? 'void' : 'posted'} /></>}>
      {detail.bill.review && <Alert variant="warning" className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-0.5"><strong className="font-medium">{REVIEW_TEXT[detail.bill.review.kind ?? 'review'].heading} · {detail.bill.review.flaggedAt.slice(0, 10)}</strong>{detail.bill.review.note && <span>{detail.bill.review.note}</span>}</div>
        <div className="flex gap-2"><Button variant="outline" onClick={() => setReviewDialog('flag')}>Change</Button><Button onClick={() => setReviewDialog('reviewed')}>{REVIEW_TEXT[detail.bill.review.kind ?? 'review'].done}</Button></div>
      </Alert>}
      <Table aria-label="Books on this bill">
        <TableHeader><TableRow><TableHead>Book</TableHead><TableHead>Supplied by</TableHead><TableHead className="text-right">Copies</TableHead><TableHead className="text-right">Returned</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
        <TableBody>{(() => {
          const row = (item: BillDetail['lines'][number], indent = false) => <TableRow key={item.line.id}>
            <TableCell className={indent ? 'pl-8' : undefined}><BookLink bookId={item.line.bookId} title={item.title} className="min-h-11" />
              {item.creatorId && item.creatorName && item.creatorId !== item.line.settlementPartnerId && <div className="text-xs text-muted-foreground">by <PartnerLink partnerId={item.creatorId} name={item.creatorName} /></div>}</TableCell>
            <TableCell><PartnerLink partnerId={item.line.settlementPartnerId} name={item.supplierName} /></TableCell><TableCell className="text-right tabular-nums">{item.line.quantity}</TableCell><TableCell className="text-right tabular-nums">{item.returnedQuantity || ''}</TableCell><TableCell className="text-right tabular-nums">{money(item.line.netSellingAmountPaise)}</TableCell>
          </TableRow>
          const packIds = [...new Set(detail.lines.flatMap((item) => item.line.comboPackId ? [item.line.comboPackId] : []))]
          return [
            ...detail.lines.filter((item) => !item.line.comboPackId).map((item) => row(item)),
            ...packIds.flatMap((packId) => {
              const members = detail.lines.filter((item) => item.line.comboPackId === packId)
              const first = members[0].line
              return [
                <TableRow key={`pack-${packId}`} className="bg-muted/50"><TableCell colSpan={5} className="font-medium">{first.comboPackName ?? 'Combo pack'} × {first.quantity} · {money((first.comboPackPricePaise ?? 0) * first.quantity)}</TableCell></TableRow>,
                ...members.map((item) => row(item, true)),
              ]
            }),
          ]
        })()}</TableBody>
      </Table>
      <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm sm:ml-auto sm:w-72">
        <dt className="text-muted-foreground">Total MRP</dt><dd className="text-right font-medium tabular-nums">{money(detail.bill.grossMrpPaise)}</dd>
        {(detail.bill.billDiscountPaise ?? 0) > 0 && <><dt className="text-muted-foreground">Discount on total</dt><dd className="text-right font-medium text-success tabular-nums">− {money(detail.bill.billDiscountPaise!)}</dd></>}
        <dt className="text-muted-foreground">{detail.bill.shortPaidPaise || detail.bill.overPaidPaise ? 'Bill total' : 'Customer paid'}</dt><dd className="text-right font-medium tabular-nums">{money(detail.bill.netSalePaise)}</dd>
        {(detail.bill.shortPaidPaise ?? 0) > 0 && <><dt className="text-warning">Paid {money(detail.bill.shortPaidPaise!)} short · store loss</dt><dd className="text-right font-medium tabular-nums">{money(detail.bill.netSalePaise - detail.bill.shortPaidPaise!)} received</dd></>}
        {(detail.bill.overPaidPaise ?? 0) > 0 && <><dt className="text-success">Paid {money(detail.bill.overPaidPaise!)} extra · store gain</dt><dd className="text-right font-medium tabular-nums">{money(detail.bill.netSalePaise + detail.bill.overPaidPaise!)} received</dd></>}
      </dl>
      <div className="grid gap-1">
        <h3 className="text-sm font-medium">Payments</h3>
        {detail.payments.length === 0 ? <p className="text-sm text-muted-foreground">No payment (zero total).</p> : <ul className="grid gap-1 text-sm tabular-nums">{detail.payments.map((payment) => <li key={payment.id}>
          {payment.paymentMode === 'cash' || payment.paymentMode === 'split-cash' ? 'Cash' : 'Online'} {money(payment.amountPaise)}{payment.reference ? ` · ${payment.reference}` : ''}
        </li>)}</ul>}
      </div>
      {detail.returns.length > 0 && <div className="grid gap-1"><h3 className="text-sm font-medium">Returns</h3><ul className="grid gap-2 text-sm">{detail.returns.map((item) => <li key={item.id} className="flex flex-wrap items-center gap-2">
        <span>{item.businessDate} · {item.lines.map((line) => `${detail.lines.find((entry) => entry.line.id === line.salesLineId)?.title ?? 'Book'} × ${line.quantity}`).join(', ')} · refund {money(item.refundPaise)} ({item.refundMode}) · {item.reason}</span>{' '}
        <DeleteButton as="button" type="SalesReturn" id={item.id} name={`return from ${item.businessDate}`} onError={setError}
          onDone={(done) => { setMessage(done); void openDetail(detail.bill.id).then(refresh) }} />
      </li>)}</ul></div>}
      <div className="grid gap-1">
        <h3 className="text-sm font-medium">History</h3>
        <ul className="grid gap-1 text-sm text-muted-foreground">{detail.audits.map((audit) => <li key={audit.id}>
          {audit.createdAt.slice(0, 10)} · {historyLabel[audit.operation] ?? audit.operation}{audit.operation === 'sales-return' || audit.operation === 'posted' || !audit.reason ? '' : ` · ${audit.reason}`}
        </li>)}</ul>
      </div>
      {detail.bill.status === 'posted' && !detail.fairOpen && <Alert variant="warning">{detail.fairName} is closed, so this bill cannot be changed.</Alert>}
      {canChange && returning && <div className="grid gap-4 border-t pt-4">
        <h3 className="text-sm font-medium">Return books</h3>
        <FormGrid>
          {returnable.map((item) => {
            const left = item.line.quantity - item.returnedQuantity
            return <Field key={item.line.id} label={`Return quantity of ${item.title}`}>
              <input type="number" min="0" max={left} inputMode="numeric" value={returnQuantities[item.line.id] ?? ''} placeholder={`Up to ${left}`}
                onChange={(event) => setReturnQuantities((current) => ({ ...current, [item.line.id]: event.target.value }))} />
            </Field>
          })}
          <Field label="Refund paid by"><select value={refundMode} onChange={(event) => setRefundMode(event.target.value as 'cash' | 'online')}><option value="cash">Cash</option><option value="online">Online</option></select></Field>
          <Field label="Return date"><input type="date" value={returnDate} onChange={(event) => setReturnDate(event.target.value)} /></Field>
          <Field label="Reason for return" className="sm:col-span-2"><input required value={returnReason} onChange={(event) => setReturnReason(event.target.value)} /></Field>
        </FormGrid>
        <p className="text-sm text-muted-foreground">The refund is the book’s share of what the customer paid{(detail.bill.shortPaidPaise ?? 0) > 0 ? `; as this bill was paid ${money(detail.bill.shortPaidPaise!)} short, refunds never add up to more than was received` : ''}. Stock goes back to {detail.fairName}.</p>
        <CardFooter>
          <Button variant="outline" onClick={() => setReturning(false)}>Cancel</Button>
          <Button disabled={busy} onClick={() => void saveReturn()}>{busy ? 'Saving…' : 'Save return'}</Button>
        </CardFooter>
      </div>}
      <CardFooter>
        <DeleteButton as="button" type="SalesBill" id={detail.bill.id} name={`bill ${billLabel(detail.bill)}`} onError={setError}
          onDone={(done) => { setMessage(done); closeDetail(); void refresh() }} />
        {canChange && !returning && detail.returns.length === 0 && <Button variant="outline" onClick={() => openBillForEdit(detail.bill.id)}>Edit bill</Button>}
        {!detail.bill.review && <Button variant="outline" onClick={() => setReviewDialog('flag')}><Flag aria-hidden />Flag or mark pending</Button>}
        {canChange && !returning && detail.payments.length > 0 && !detail.bill.overPaidPaise && <Button variant="outline" onClick={() => setRecordingShort(true)}>Record short payment</Button>}
        {canChange && !returning && detail.returns.length === 0 && <Button variant="outline" onClick={() => setVoiding(true)}>Void bill</Button>}
        {canChange && !returning && returnable.length > 0 && <Button onClick={() => setReturning(true)}>Return books</Button>}
      </CardFooter>
    </Dialog>}

    <Card>
      <CardHeader><CardTitle>{results.length} {results.length === 1 ? 'bill' : 'bills'}</CardTitle>
        {dateResult && <section aria-label={dateResult.title} className="grid w-full gap-1 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
          <div className="flex items-start justify-between gap-2"><strong className="font-medium">{dateResult.summary}</strong><Button size="sm" variant="outline" onClick={() => setDateResult(undefined)}>Close</Button></div>
          <ul className="grid gap-0.5">{dateResult.skipped.map((item) => <li key={item.label}>{item.label}: {item.why}</li>)}</ul>
        </section>}
        {selecting && <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setSelected(new Set(results.slice(0, SHOWN).map((bill) => bill.id)))}>Select all shown</Button>
          <Button disabled={shownSelected.length === 0} onClick={() => setChangingDate(true)}>Change date ({shownSelected.length})</Button>
          <Button disabled={shownSelected.length === 0} onClick={() => setChangingPayment(true)}>Change payment ({shownSelected.length})</Button>
        </div>}
      </CardHeader>
      {results.length === 0 ? <p className="text-sm text-muted-foreground">No bills match.</p> : <Table aria-label="Bills">
        <TableHeader><TableRow>{selecting && <TableHead><span className="sr-only">Select</span></TableHead>}<TableHead>Bill</TableHead><TableHead>Fair</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
        <TableBody>{results.slice(0, SHOWN).map((bill) => <TableRow className="bill-row cursor-pointer" key={bill.id} aria-selected={selecting ? selected.has(bill.id) : undefined}
          onClick={(event) => { if ((event.target as HTMLElement).closest('button, input')) return; if (selecting) toggleSelected(bill.id); else void openDetail(bill.id) }}>
          {selecting && <TableCell><input type="checkbox" className="size-5 accent-[var(--primary)]" aria-label={`Select bill ${billLabel(bill)}`} checked={selected.has(bill.id)} onChange={() => toggleSelected(bill.id)} /></TableCell>}
          <TableCell className="font-medium"><button type="button" className="min-h-11 cursor-pointer text-left" aria-label={`Open bill ${billLabel(bill)}`} onClick={() => { if (selecting) toggleSelected(bill.id); else void openDetail(bill.id) }}>{billLabel(bill)}</button></TableCell>
          <TableCell>{fairName(bill.fairId)}</TableCell>
          <TableCell>{bill.businessDate}</TableCell>
          <TableCell className="text-right tabular-nums">{money(bill.netSalePaise)}</TableCell>
          <TableCell><span className="flex flex-wrap gap-1"><StatusBadge status={bill.status} />{bill.review && <ReviewBadge review={bill.review} />}{(bill.shortPaidPaise ?? 0) > 0 && <span className="rounded-md bg-warning/15 px-2 py-0.5 text-xs font-medium text-warning">Short {money(bill.shortPaidPaise!)}</span>}{(bill.overPaidPaise ?? 0) > 0 && <span className="rounded-md bg-success/15 px-2 py-0.5 text-xs font-medium text-success">Extra {money(bill.overPaidPaise!)}</span>}</span></TableCell>
          <TableCell className="text-right"><Button size="sm" variant="outline" aria-label={`Details for bill ${billLabel(bill)}`} onClick={() => void openDetail(bill.id)}>Details</Button></TableCell>
        </TableRow>)}</TableBody>
      </Table>}
      {results.length > SHOWN && <p className="text-sm text-muted-foreground">Showing the newest {SHOWN}. Choose a fair, date or bill number to narrow the list.</p>}
    </Card>
    </div>
  </>
}
