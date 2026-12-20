import { useCallback, useEffect, useState } from 'react'
import { repository } from '../db/localRepository'
import { SalesService, type BillDetail } from '../services/transactions'
import { filterBills } from '../domain/billSearch'
import { sortByName } from '../domain/alphabetFilter'
import { todayLocal } from '../domain/dates'
import type { EntityEnvelope } from '../types/domain'
import Toast from '../components/Toast'
import VoidBillDialog from '../components/VoidBillDialog'
import DeleteButton from '../components/DeleteButton'

type Bill = Extract<EntityEnvelope, { type: 'SalesBill' }>
type Fair = Extract<EntityEnvelope, { type: 'Fair' }>

const SHOWN = 50
const money = (paise: number) => `₹${(paise / 100).toFixed(2)}`
const billLabel = (bill: Bill) => `${bill.billBookCode} · ${bill.billNumber}`
const historyLabel: Record<string, string> = { posted: 'Saved', 'sales-bill-edited': 'Edited', void: 'Voided', 'sales-return': 'Books returned' }

const sales = new SalesService(repository)

export default function Bills() {
  const [fairs, setFairs] = useState<Fair[]>([])
  const [bills, setBills] = useState<Bill[]>([])
  const [fairId, setFairId] = useState('')
  const [date, setDate] = useState('')
  const [number, setNumber] = useState('')
  const [detail, setDetail] = useState<BillDetail>()
  const [returning, setReturning] = useState(false)
  const [returnQuantities, setReturnQuantities] = useState<Record<string, string>>({})
  const [refundMode, setRefundMode] = useState<'cash' | 'online'>('cash')
  const [returnDate, setReturnDate] = useState(todayLocal)
  const [returnReason, setReturnReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [voiding, setVoiding] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const dismissMessage = useCallback(() => setMessage(''), [])
  const dismissError = useCallback(() => setError(''), [])

  const load = useCallback(() => Promise.all([
    repository.getAll('Fair') as Promise<Fair[]>,
    repository.getAll('SalesBill') as Promise<Bill[]>,
  ]), [])
  const refresh = async () => {
    const [nextFairs, nextBills] = await load()
    setFairs(nextFairs)
    setBills(nextBills)
  }
  useEffect(() => {
    let cancelled = false
    void load().then(([nextFairs, nextBills]) => {
      if (cancelled) return
      setFairs(nextFairs)
      setBills(nextBills)
    })
    return () => { cancelled = true }
  }, [load])

  const fairName = (id: string) => fairs.find((fair) => fair.id === id)?.name ?? 'Unknown fair'
  const results = filterBills(bills, { fairId: fairId || undefined, date: date || undefined, number })

  async function openDetail(billId: string) {
    setError('')
    try {
      const next = await sales.billDetail(billId)
      setDetail(next)
      setReturning(false)
      setReturnQuantities({})
      setReturnReason('')
      setReturnDate(todayLocal())
      setRefundMode(next.payments.some((payment) => payment.paymentMode === 'cash' || payment.paymentMode === 'split-cash') ? 'cash' : 'online')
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

  const returnable = detail?.lines.filter((item) => item.line.quantity > item.returnedQuantity) ?? []
  const canChange = detail?.bill.status === 'posted' && detail.fairOpen
  return <>
    <header className="page-header"><div><p className="eyebrow">Find, check and return</p><h1>Bills</h1></div></header>
    <Toast message={message} error={error} onDismissMessage={dismissMessage} onDismissError={dismissError} />
    {voiding && detail && <VoidBillDialog billLabel={billLabel(detail.bill)} busy={busy} onConfirm={(reason) => void voidBill(reason)} onCancel={() => setVoiding(false)} />}
    <section className="panel bill-filters">
      <label>Fair<select value={fairId} onChange={(event) => setFairId(event.target.value)}><option value="">All fairs</option>{sortByName(fairs, (fair) => fair.name).map((fair) => <option key={fair.id} value={fair.id}>{fair.name}</option>)}</select></label>
      <label>Date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
      <label>Bill number<input inputMode="numeric" value={number} onChange={(event) => setNumber(event.target.value)} /></label>
      {(fairId || date || number) && <button className="secondary" onClick={() => { setFairId(''); setDate(''); setNumber('') }}>Clear filters</button>}
    </section>

    {detail && <section className="panel bill-detail" aria-labelledby="bill-detail-title">
      <div className="bill-detail-heading">
        <h2 id="bill-detail-title">Bill {billLabel(detail.bill)}</h2>
        <button className="secondary" onClick={() => setDetail(undefined)}>Close</button>
      </div>
      <p>{detail.fairName} · {detail.bill.businessDate} · {detail.bill.status === 'void' ? 'Void' : 'Posted'}</p>
      <table className="report-table" aria-label="Books on this bill">
        <thead><tr><th>Book</th><th>Supplied by</th><th>Copies</th><th>Returned</th><th>Amount</th></tr></thead>
        <tbody>{detail.lines.map((item) => <tr key={item.line.id}>
          <td>{item.title}</td><td>{item.supplierName}</td><td>{item.line.quantity}</td><td>{item.returnedQuantity || ''}</td><td>{money(item.line.netSellingAmountPaise)}</td>
        </tr>)}</tbody>
      </table>
      <div className="totals"><span>Total MRP</span><strong>{money(detail.bill.grossMrpPaise)}</strong><span>Customer paid</span><strong>{money(detail.bill.netSalePaise)}</strong></div>
      <h3>Payments</h3>
      {detail.payments.length === 0 ? <p>No payment (zero total).</p> : <ul>{detail.payments.map((payment) => <li key={payment.id}>
        {payment.paymentMode === 'cash' || payment.paymentMode === 'split-cash' ? 'Cash' : 'Online'} {money(payment.amountPaise)}{payment.reference ? ` · ${payment.reference}` : ''}
      </li>)}</ul>}
      {detail.returns.length > 0 && <><h3>Returns</h3><ul>{detail.returns.map((item) => <li key={item.id}>
        {item.businessDate} · {item.lines.map((line) => `${detail.lines.find((entry) => entry.line.id === line.salesLineId)?.title ?? 'Book'} × ${line.quantity}`).join(', ')} · refund {money(item.refundPaise)} ({item.refundMode}) · {item.reason}{' '}
        <DeleteButton type="SalesReturn" id={item.id} name={`return from ${item.businessDate}`} onError={setError}
          onDone={(done) => { setMessage(done); void openDetail(detail.bill.id).then(refresh) }} />
      </li>)}</ul></>}
      <h3>History</h3>
      <ul>{detail.audits.map((audit) => <li key={audit.id}>
        {audit.createdAt.slice(0, 10)} · {historyLabel[audit.operation] ?? audit.operation}{audit.operation === 'sales-return' || audit.operation === 'posted' ? '' : ` · ${audit.reason}`}
      </li>)}</ul>
      {detail.bill.status === 'posted' && !detail.fairOpen && <p className="hint">{detail.fairName} is closed, so this bill cannot be changed.</p>}
      {canChange && !returning && <div className="bill-actions">
        {returnable.length > 0 && <button className="primary" onClick={() => setReturning(true)}>Return books</button>}
        {detail.returns.length === 0 && <button className="secondary" onClick={() => setVoiding(true)}>Void bill</button>}
      </div>}
      <div className="bill-actions">
        <DeleteButton type="SalesBill" id={detail.bill.id} name={`bill ${billLabel(detail.bill)}`} onError={setError}
          onDone={(done) => { setMessage(done); setDetail(undefined); void refresh() }} />
      </div>
      {canChange && returning && <div className="return-form form-grid">
        <h3 className="full-row">Return books</h3>
        {returnable.map((item) => {
          const left = item.line.quantity - item.returnedQuantity
          return <label key={item.line.id}>Return quantity of {item.title}
            <input type="number" min="0" max={left} inputMode="numeric" value={returnQuantities[item.line.id] ?? ''} placeholder={`Up to ${left}`}
              onChange={(event) => setReturnQuantities((current) => ({ ...current, [item.line.id]: event.target.value }))} />
          </label>
        })}
        <label>Refund paid by<select value={refundMode} onChange={(event) => setRefundMode(event.target.value as 'cash' | 'online')}><option value="cash">Cash</option><option value="online">Online</option></select></label>
        <label>Return date<input type="date" value={returnDate} onChange={(event) => setReturnDate(event.target.value)} /></label>
        <label>Reason for return<input required value={returnReason} onChange={(event) => setReturnReason(event.target.value)} /></label>
        <p className="full-row hint">The refund is the book’s share of what the customer paid. Stock goes back to {detail.fairName}.</p>
        <button className="primary" disabled={busy} onClick={() => void saveReturn()}>{busy ? 'Saving…' : 'Save return'}</button>
        <button className="secondary" onClick={() => setReturning(false)}>Cancel</button>
      </div>}
    </section>}

    <section className="list-panel">
      <h2>{results.length} {results.length === 1 ? 'bill' : 'bills'}</h2>
      {results.slice(0, SHOWN).map((bill) => <div className="list-row bill-row" key={bill.id}>
        <span><strong>{billLabel(bill)}</strong><small>{fairName(bill.fairId)} · {bill.businessDate} · {money(bill.netSalePaise)}{bill.status === 'void' ? ' · void' : ''}</small></span>
        <button className="secondary" aria-label={`Details for bill ${billLabel(bill)}`} onClick={() => void openDetail(bill.id)}>Details</button>
      </div>)}
      {results.length > SHOWN && <p>Showing the newest {SHOWN}. Choose a fair, date or bill number to narrow the list.</p>}
      {results.length === 0 && <p>No bills match.</p>}
    </section>
  </>
}
