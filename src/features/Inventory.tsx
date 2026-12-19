import { useEffect, useState } from 'react'
import { EncryptedRepository } from '../db/encryptedRepository'
import { InventoryService } from '../services/transactions'
import { useAppStore } from '../stores/appStore'
import type { EntityEnvelope } from '../types/domain'

export default function Inventory() {
  const dek = useAppStore((state) => state.dek)
  const repository = dek ? new EncryptedRepository(dek) : null
  const [tab, setTab] = useState<'receive' | 'count'>('receive')
  const [fairs, setFairs] = useState<Extract<EntityEnvelope, { type: 'Fair' }>[]>([])
  const [fairId, setFairId] = useState('')
  const [partners, setPartners] = useState<Extract<EntityEnvelope, { type: 'Partner' }>[]>([])
  const [partnerId, setPartnerId] = useState('')
  const [books, setBooks] = useState<Extract<EntityEnvelope, { type: 'Book' }>[]>([])
  const [supplies, setSupplies] = useState<Extract<EntityEnvelope, { type: 'BookSupply' }>[]>([])
  const [reference, setReference] = useState('')
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [selected, setSelected] = useState<Record<string, number>>({})
  const [supplyId, setSupplyId] = useState('')
  const [counted, setCounted] = useState('')
  const [reason, setReason] = useState('')
  const [stock, setStock] = useState<Record<string, number>>({})
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function refresh() {
    if (!repository) return
    const all = await repository.getAll()
    setFairs(all.filter((item): item is Extract<EntityEnvelope, { type: 'Fair' }> => item.type === 'Fair'))
    setPartners(all.filter((item): item is Extract<EntityEnvelope, { type: 'Partner' }> => item.type === 'Partner'))
    setBooks(all.filter((item): item is Extract<EntityEnvelope, { type: 'Book' }> => item.type === 'Book'))
    setSupplies(all.filter((item): item is Extract<EntityEnvelope, { type: 'BookSupply' }> => item.type === 'BookSupply'))
    const service = new InventoryService(repository)
    setStock(await service.availableStock(fairId || undefined))
  }

  useEffect(() => { refresh() }, [dek])

  async function receive() {
    setError(''); setMessage('')
    if (!repository || !fairId || !partnerId) return setError('Select a fair and partner')
    const lines = Object.entries(selected).filter(([, quantity]) => quantity > 0).map(([bookSupplyId, quantity]) => ({ bookSupplyId, quantity }))
    try {
      await new InventoryService(repository).receive(fairId, partnerId, reference, date, lines)
      setSelected({}); setReference(''); setMessage('Stock receipt saved.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Receipt could not be saved') }
  }

  async function adjust() {
    setError(''); setMessage('')
    if (!repository || !fairId || !supplyId) return setError('Select a fair and book supply')
    try {
      await new InventoryService(repository).adjust(fairId, supplyId, Number(counted), reason, date)
      setCounted(''); setReason(''); setMessage('Stock count posted.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Stock count could not be saved') }
  }

  const partnerSupplies = supplies.filter((supply) => supply.settlementPartnerId === partnerId)

  return <>
    <header className="page-header"><h1>Inventory</h1></header>
    <div className="segmented">
      <button className={tab === 'receive' ? 'active' : ''} onClick={() => setTab('receive')}>Receive books</button>
      <button className={tab === 'count' ? 'active' : ''} onClick={() => setTab('count')}>Stock count</button>
    </div>
    {message && <p className="success">{message}</p>}
    {error && <p className="error">{error}</p>}
    {tab === 'receive' ? (
      <section className="panel form-grid">
        <h2>Receive a batch</h2>
        <label>Fair<select value={fairId} onChange={(event) => { setFairId(event.target.value); setPartnerId('') }}><option value="">Select fair</option>{fairs.map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></label>
        <label>Partner<select value={partnerId} onChange={(event) => setPartnerId(event.target.value)}><option value="">Select partner</option>{partners.map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></label>
        <label>Receipt reference<input value={reference} onChange={(event) => setReference(event.target.value)} /></label>
        <label>Receipt date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <div className="full-row">
          {partnerSupplies.map((supply) => {
            const book = books.find((item) => item.id === supply.bookId)
            return <div className="quantity-row" key={supply.id}>
              <strong>{book?.title ?? 'Unknown book'}</strong>
              <button className="small" onClick={() => setSelected((value) => ({ ...value, [supply.id]: Math.max(0, (value[supply.id] ?? 0) - 1) }))}>−</button>
              <input inputMode="numeric" aria-label={`Quantity for ${book?.title}`} value={selected[supply.id] ?? 0} onChange={(event) => setSelected((value) => ({ ...value, [supply.id]: Math.max(0, Number(event.target.value) || 0) }))} />
              <button className="small" onClick={() => setSelected((value) => ({ ...value, [supply.id]: (value[supply.id] ?? 0) + 1 }))}>+</button>
            </div>
          })}
          {partnerSupplies.length === 0 && <p>Select a partner with registered book supplies.</p>}
        </div>
        <button className="primary" onClick={receive}>Save receipt</button>
      </section>
    ) : (
      <section className="panel form-grid">
        <h2>Post a physical count</h2>
        <label>Fair<select value={fairId} onChange={(event) => setFairId(event.target.value)}><option value="">Select fair</option>{fairs.map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></label>
        <label>Book supply<select value={supplyId} onChange={(event) => setSupplyId(event.target.value)}><option value="">Select supply</option>{supplies.map((supply) => {
          const book = books.find((item) => item.id === supply.bookId)
          return <option value={supply.id} key={supply.id}>{book?.title ?? 'Unknown book'}</option>
        })}</select></label>
        <label>Calculated stock<input value={supplyId ? stock[supplyId] ?? 0 : ''} readOnly /></label>
        <label>Counted quantity<input type="number" min="0" value={counted} onChange={(event) => setCounted(event.target.value)} /></label>
        <label>Reason required<input value={reason} onChange={(event) => setReason(event.target.value)} /></label>
        <button className="primary" onClick={adjust}>Post count</button>
      </section>
    )}
  </>
}
