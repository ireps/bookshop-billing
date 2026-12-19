import { useEffect, useState } from 'react'
import { EncryptedRepository } from '../db/encryptedRepository'
import { InventoryService, SalesService } from '../services/transactions'
import { useAppStore } from '../stores/appStore'
import type { EntityEnvelope } from '../types/domain'

interface DraftLine { supply: Extract<EntityEnvelope, { type: 'BookSupply' }>; quantity: number }

export default function Sales() {
  const dek = useAppStore((state) => state.dek)
  const repository = dek ? new EncryptedRepository(dek) : null
  const [fairs, setFairs] = useState<Extract<EntityEnvelope, { type: 'Fair' }>[]>([])
  const [fairId, setFairId] = useState('')
  const [billBook, setBillBook] = useState('A')
  const [billNumber, setBillNumber] = useState('')
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [search, setSearch] = useState('')
  const [books, setBooks] = useState<Extract<EntityEnvelope, { type: 'Book' }>[]>([])
  const [supplies, setSupplies] = useState<Extract<EntityEnvelope, { type: 'BookSupply' }>[]>([])
  const [partners, setPartners] = useState<Extract<EntityEnvelope, { type: 'Partner' }>[]>([])
  const [lines, setLines] = useState<DraftLine[]>([])
  const [combo, setCombo] = useState('')
  const [paymentMode, setPaymentMode] = useState<'cash' | 'online' | 'split'>('cash')
  const [cash, setCash] = useState('')
  const [online, setOnline] = useState('')
  const [onlineReference, setOnlineReference] = useState('')
  const [stock, setStock] = useState<Record<string, number>>({})
  const [bills, setBills] = useState<Extract<EntityEnvelope, { type: 'SalesBill' }>[]>([])
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [review, setReview] = useState(false)

  async function refresh() {
    if (!repository) return
    const all = await repository.getAll()
    setFairs(all.filter((item): item is Extract<EntityEnvelope, { type: 'Fair' }> => item.type === 'Fair'))
    setBooks(all.filter((item): item is Extract<EntityEnvelope, { type: 'Book' }> => item.type === 'Book'))
    setSupplies(all.filter((item): item is Extract<EntityEnvelope, { type: 'BookSupply' }> => item.type === 'BookSupply'))
    setPartners(all.filter((item): item is Extract<EntityEnvelope, { type: 'Partner' }> => item.type === 'Partner'))
    setBills(all.filter((item): item is Extract<EntityEnvelope, { type: 'SalesBill' }> => item.type === 'SalesBill').sort((a, b) => b.enteredAt.localeCompare(a.enteredAt)))
    setStock(await new InventoryService(repository).availableStock(fairId || undefined))
  }
  useEffect(() => { refresh() }, [dek, fairId])

  const gross = lines.reduce((sum, line) => sum + line.quantity * line.supply.mrpPaise, 0)
  const net = combo ? Math.round(Number(combo) * 100) : Math.floor(gross - gross * 1000 / 10_000)

  function addLine(supply: Extract<EntityEnvelope, { type: 'BookSupply' }>) {
    setLines((current) => {
      const existing = current.find((line) => line.supply.id === supply.id)
      return existing ? current.map((line) => line.supply.id === supply.id ? { ...line, quantity: line.quantity + 1 } : line) : [...current, { supply, quantity: 1 }]
    })
  }

  async function save() {
    setError(''); setMessage('')
    if (!repository || !fairId) return setError('Select an active fair')
    try {
      const bill = await new SalesService(repository).saveSale({
        fairId, billBookCode: billBook, billNumber, businessDate: date,
        lines: lines.map((line) => {
          const book = books.find((item) => item.id === line.supply.bookId)
          return {
            bookSupplyId: line.supply.id, quantity: line.quantity, mrpUnitPaise: line.supply.mrpPaise,
            storeShareBps: line.supply.storeShareBps, bookId: line.supply.bookId,
            creatorPartnerId: book?.creatorPartnerId ?? '', settlementPartnerId: line.supply.settlementPartnerId,
          }
        }),
        comboPricePaise: combo ? net : undefined,
        paymentMode,
        cashPaise: paymentMode === 'split' ? Number(cash) * 100 : undefined,
        onlinePaise: paymentMode === 'split' ? Number(online) * 100 : undefined,
        onlineReference,
      })
      setMessage(`Bill ${bill.billNumber} saved`)
      setLines([]); setCombo(''); setBillNumber(''); setCash(''); setOnline(''); setReview(false)
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Bill not saved') }
  }

  async function voidBill(billId: string) {
    const reason = window.prompt('Reason for voiding this bill')
    if (!reason?.trim() || !repository) return
    try {
      await new SalesService(repository).voidSale(billId, fairId, date, reason)
      setMessage('Bill voided with stock and ledger reversals.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Bill could not be voided') }
  }

  const matches = search.trim() ? supplies.filter((supply) => {
    const book = books.find((item) => item.id === supply.bookId)
    const partner = partners.find((item) => item.id === supply.settlementPartnerId)
    return `${book?.title ?? ''} ${partner?.name ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())
  }).slice(0, 20) : []

  return <>
    <header className="page-header"><h1>Record a sale</h1></header>
    {message && <p className="success">{message}</p>}
    {error && <p className="error">{error}</p>}
    <section className="panel form-grid">
      <label>Fair<select value={fairId} onChange={(event) => setFairId(event.target.value)}><option value="">Select fair</option>{fairs.map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></label>
      <label>Bill book<select value={billBook} onChange={(event) => setBillBook(event.target.value)}>{(fairs.find((fair) => fair.id === fairId)?.billBooks ?? ['A']).map((book) => <option key={book} value={book}>{book}</option>)}</select></label>
      <label>Physical bill number<input value={billNumber} onChange={(event) => setBillNumber(event.target.value)} /></label>
      <label>Sale date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
    </section>
    <section className="panel">
      <label>Search book or partner<input placeholder="Search title or partner" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      {matches.map((supply) => {
        const book = books.find((item) => item.id === supply.bookId)
        const partner = partners.find((item) => item.id === supply.settlementPartnerId)
        return <button className="search-row" key={supply.id} onClick={() => addLine(supply)}><strong>{book?.title}</strong><span>{partner?.name} · ₹{(supply.mrpPaise / 100).toFixed(2)} · {stock[supply.id] ?? 0} left</span></button>
      })}
    </section>
    {lines.length > 0 && <section className="panel">
      <h2>Selected books</h2>
      {lines.map((line) => {
        const book = books.find((item) => item.id === line.supply.bookId)
        return <div className="quantity-row" key={line.supply.id}><strong>{book?.title}</strong><button className="small" onClick={() => setLines((value) => value.map((item) => item.supply.id === line.supply.id ? { ...item, quantity: Math.max(1, item.quantity - 1) } : item))}>−</button><span>{line.quantity}</span><button className="small" onClick={() => setLines((value) => value.map((item) => item.supply.id === line.supply.id ? { ...item, quantity: item.quantity + 1 } : item))}>+</button><button className="secondary" onClick={() => setLines((value) => value.filter((item) => item.supply.id !== line.supply.id))}>Remove</button></div>
      })}
      <div className="totals"><span>Gross MRP</span><strong>₹{(gross / 100).toFixed(2)}</strong><span>Customer pays</span><strong>₹{(net / 100).toFixed(2)}</strong></div>
      <label>Combo / custom final price (rupees, optional)<input type="number" min="0" step="0.01" value={combo} onChange={(event) => setCombo(event.target.value)} /></label>
      <div className="segmented"><button className={paymentMode === 'cash' ? 'active' : ''} onClick={() => setPaymentMode('cash')}>Cash</button><button className={paymentMode === 'online' ? 'active' : ''} onClick={() => setPaymentMode('online')}>Online</button><button className={paymentMode === 'split' ? 'active' : ''} onClick={() => setPaymentMode('split')}>Split</button></div>
      {paymentMode === 'online' && <label>Online reference (optional)<input value={onlineReference} onChange={(event) => setOnlineReference(event.target.value)} /></label>}
      {paymentMode === 'split' && <div className="form-grid"><label>Cash amount<input type="number" step="0.01" value={cash} onChange={(event) => setCash(event.target.value)} /></label><label>Online amount<input type="number" step="0.01" value={online} onChange={(event) => setOnline(event.target.value)} /></label></div>}
      <button className="primary" onClick={() => setReview(true)}>Review bill</button>
    </section>}
    {review && <section className="panel"><h2>Review bill {billNumber}</h2><p>{gross} paise MRP · {net} paise customer pays · {paymentMode}</p><button className="primary" onClick={save}>Save bill</button><button className="secondary" onClick={() => setReview(false)}>Edit</button></section>}
    <section className="list-panel"><h2>Recent bills</h2>{bills.slice(0, 10).map((bill) => <div className="list-row" key={bill.id}><strong>{bill.billNumber} · {bill.status}</strong>{bill.status === 'posted' && <button className="secondary" onClick={() => voidBill(bill.id)}>Void</button>}</div>)}</section>
  </>
}
