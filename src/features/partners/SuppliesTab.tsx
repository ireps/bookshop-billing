import { useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { repository } from '../../db/localRepository'
import { BookService } from '../../services/masterData'
import { supplyPriceAtDate } from '../../domain/pricing'
import { todayLocal } from '../../domain/dates'
import { sortByName } from '../../domain/alphabetFilter'
import { supplyFormSchema } from '../../forms/schemas'
import Field from '../../components/Field'
import DeleteButton from '../../components/DeleteButton'
import EditHistory from './EditHistory'
import type { Supply, TabProps } from './usePartnersData'

type SupplyFormInput = z.input<typeof supplyFormSchema>
type SupplyFormOutput = z.output<typeof supplyFormSchema>

const emptySupply = (): SupplyFormInput => ({
  bookId: '', settlementPartnerId: '', mrp: '', salePrice: '', effectiveDate: todayLocal(),
})

interface SupplyDraft {
  bookId: string; settlementPartnerId: string; mrp: string; salePrice: string
  effectiveDate: string; active: boolean; lowStockThreshold: string; correctionReason: string
}

function draftFor(supply: Supply): SupplyDraft {
  const today = todayLocal()
  const prices = supplyPriceAtDate(supply, today)
  return {
    bookId: supply.bookId,
    settlementPartnerId: supply.settlementPartnerId,
    mrp: (prices.mrpPaise / 100).toFixed(2),
    salePrice: (prices.salePricePaise / 100).toFixed(2),
    effectiveDate: today,
    active: supply.active,
    lowStockThreshold: supply.lowStockThreshold === undefined ? '' : String(supply.lowStockThreshold),
    correctionReason: '',
  }
}

export default function SuppliesTab({ data, refresh, shown, setMessage, setError, initialEditId }: TabProps & { initialEditId: string }) {
  const { partners, books, supplies, audits } = data
  const { register, handleSubmit, setValue, control, formState: { errors } } = useForm<SupplyFormInput, unknown, SupplyFormOutput>({
    resolver: zodResolver(supplyFormSchema),
    defaultValues: emptySupply(),
  })
  const mrp = useWatch({ control, name: 'mrp' })
  const chosenPartnerId = useWatch({ control, name: 'settlementPartnerId' })
  const chosenBookId = useWatch({ control, name: 'bookId' })
  const [editingSupplyId, setEditingSupplyId] = useState(initialEditId)
  const [editedDraft, setSupplyDraft] = useState<SupplyDraft>()
  // Opened from the Creator catalogue: the edit panel starts filled from that supply once the supplies have loaded.
  const initialDraft = useMemo(() => {
    const supply = supplies.find((item) => item.id === initialEditId)
    return supply ? draftFor(supply) : undefined
  }, [initialEditId, supplies])
  const supplyDraft = editedDraft ?? (editingSupplyId === initialEditId ? initialDraft : undefined)

  const bookTitle = (bookId: string) => books.find((item) => item.id === bookId)?.title ?? ''
  const partnerName = (partnerId: string) => partners.find((item) => item.id === partnerId)?.name ?? ''
  const matches = (supply: Supply) => shown(bookTitle(supply.bookId), partnerName(supply.settlementPartnerId)) || shown(partnerName(supply.settlementPartnerId), bookTitle(supply.bookId))

  async function addSupply(values: SupplyFormOutput) {
    setError(''); setMessage('')
    try {
      const existing = supplies.some((item) => item.bookId === values.bookId && item.settlementPartnerId === values.settlementPartnerId)
      await new BookService(repository).createSupply({ ...values, active: true })
      // The book and supplier stay as they were; the prices and date start over.
      setValue('mrp', ''); setValue('salePrice', ''); setValue('effectiveDate', todayLocal())
      setMessage(existing
        ? `New price added to ${bookTitle(values.bookId)} · ${partnerName(values.settlementPartnerId)} from ${values.effectiveDate}.`
        : 'Price saved.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Price could not be saved') }
  }

  function editSupply(supply: Supply) {
    setEditingSupplyId(supply.id)
    setSupplyDraft(draftFor(supply))
    setError('')
  }

  async function saveSupply(supply: Supply) {
    if (!supplyDraft) return
    setError(''); setMessage('')
    try {
      await new BookService(repository).updateSupply({
        supplyId: supply.id,
        bookId: supplyDraft.bookId,
        settlementPartnerId: supplyDraft.settlementPartnerId,
        mrpPaise: Math.round(Number(supplyDraft.mrp) * 100),
        salePricePaise: Math.round(Number(supplyDraft.salePrice) * 100),
        priceEffectiveDate: supplyDraft.effectiveDate,
        active: supplyDraft.active,
        lowStockThreshold: supplyDraft.lowStockThreshold.trim() === '' ? undefined : Number(supplyDraft.lowStockThreshold),
        correctionReason: supplyDraft.correctionReason,
      })
      setEditingSupplyId('')
      setSupplyDraft(undefined)
      setMessage('Price line updated.')
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Price line could not be updated')
    }
  }

  async function merge(keep: Supply, other: Supply) {
    setError(''); setMessage('')
    try {
      await new BookService(repository).mergeSupplies(keep.id, other.id)
      if (editingSupplyId === other.id) setEditingSupplyId('')
      setMessage('Price lines merged.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Price lines could not be merged') }
  }

  const chosenPartner = partners.find((item) => item.id === chosenPartnerId)
  const hasLine = supplies.some((item) => item.bookId === chosenBookId && item.settlementPartnerId === chosenPartnerId)
  return <>
    <section className="panel form-grid"><h2>Add a price</h2>
      <Field label="Book" error={errors.bookId?.message}><select {...register('bookId')}><option value="">Select book</option>{sortByName(books, (book) => book.title).map((book) => <option value={book.id} key={book.id}>{book.title}</option>)}</select></Field>
      <Field label="Supplier" error={errors.settlementPartnerId?.message}><select {...register('settlementPartnerId')}><option value="">Select partner</option>{sortByName(partners, (partner) => partner.name).map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></Field>
      <Field label="MRP in rupees per copy" error={errors.mrp?.message}><input type="number" min="0" step="0.01" {...register('mrp')} /></Field>
      <Field label="Sale price in rupees" error={errors.salePrice?.message}><input type="number" min="0" step="0.01" {...register('salePrice')} placeholder={mrp ? `Default ₹${(Number(mrp) * 0.9).toFixed(2)}` : 'Defaults to 10% off MRP'} /></Field>
      <Field label="Price applies from" error={errors.effectiveDate?.message}><input type="date" {...register('effectiveDate')} /></Field>
      <p className="full-row hint">
        {chosenPartner && <>OnlyCartoons share: {chosenPartner.defaultStoreShareBps / 100}%, set on {chosenPartner.name} in Partners.</>}
        {hasLine && <> This book already has a price from this supplier, so the new price is added to it from the date above. Bills before that date keep the old price.</>}
      </p>
      <button className="primary" onClick={() => void handleSubmit(addSupply)()}>Save price</button>
    </section>
    <section className="list-panel"><h2>Prices</h2>{supplies.length === 0 ? <p>No prices added.</p> : sortByName(supplies, (supply) => `${bookTitle(supply.bookId)} ${partnerName(supply.settlementPartnerId)}`).filter(matches).map((supply) => {
      const book = books.find((item) => item.id === supply.bookId)
      const partner = partners.find((item) => item.id === supply.settlementPartnerId)
      const prices = supplyPriceAtDate(supply, todayLocal())
      const name = `${book?.title ?? 'Unknown book'} · ${partner?.name ?? 'Unknown partner'}`
      const history = supply.priceHistory?.length ? supply.priceHistory : [{ effectiveDate: supply.effectiveDate, mrpPaise: supply.mrpPaise, salePricePaise: supply.salePricePaise ?? Math.floor(supply.mrpPaise * 0.9) }]
      const duplicates = supplies.filter((item) => item.id !== supply.id && item.bookId === supply.bookId && item.settlementPartnerId === supply.settlementPartnerId)
      return <div className="supply-entry" key={supply.id}>
        <div className="supply-meta"><strong>{name} · MRP ₹{(prices.mrpPaise / 100).toFixed(2)} · Sale ₹{(prices.salePricePaise / 100).toFixed(2)}</strong><span>{supply.active ? 'Active' : 'Inactive'}</span><button className="secondary" onClick={() => editingSupplyId === supply.id ? setEditingSupplyId('') : editSupply(supply)}>{editingSupplyId === supply.id ? 'Cancel' : 'Edit price'}</button><DeleteButton type="BookSupply" id={supply.id} name={name} onError={setError} onDone={(done) => { if (editingSupplyId === supply.id) setEditingSupplyId(''); setMessage(done); void refresh() }} /></div>
        <ul className="price-history">{history.map((price) => <li key={price.effectiveDate}>From {price.effectiveDate}: MRP ₹{(price.mrpPaise / 100).toFixed(2)} · Sale ₹{(price.salePricePaise / 100).toFixed(2)}</li>)}</ul>
        {duplicates.map((other) => <p className="hint" key={other.id}>
          This book has another price line from {partner?.name ?? 'this supplier'} (from {other.effectiveDate}, MRP ₹{(other.mrpPaise / 100).toFixed(2)}).{' '}
          <button className="secondary" aria-label={`Merge the other ${name} line into this one`} onClick={() => void merge(supply, other)}>Merge into this line</button>
        </p>)}
        <EditHistory audits={audits} entityType="BookSupply" entityId={supply.id} />
        {editingSupplyId === supply.id && supplyDraft && <div className="form-grid supply-editor">
          <label>Book<select value={supplyDraft.bookId} onChange={(event) => setSupplyDraft({ ...supplyDraft, bookId: event.target.value })}>{sortByName(books, (item) => item.title).map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select></label>
          <label>Supplier<select value={supplyDraft.settlementPartnerId} onChange={(event) => setSupplyDraft({ ...supplyDraft, settlementPartnerId: event.target.value })}>{sortByName(partners, (item) => item.name).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
          <label>MRP (₹)<input type="number" min="0" step="0.01" value={supplyDraft.mrp} onChange={(event) => setSupplyDraft({ ...supplyDraft, mrp: event.target.value })} /></label>
          <label>Sale price (₹)<input type="number" min="0" step="0.01" value={supplyDraft.salePrice} onChange={(event) => setSupplyDraft({ ...supplyDraft, salePrice: event.target.value })} /></label>
          <label>Price applies from (can be backdated)<input type="date" value={supplyDraft.effectiveDate} onChange={(event) => setSupplyDraft({ ...supplyDraft, effectiveDate: event.target.value })} /></label>
          <label>Active<select value={supplyDraft.active ? 'yes' : 'no'} onChange={(event) => setSupplyDraft({ ...supplyDraft, active: event.target.value === 'yes' })}><option value="yes">Active</option><option value="no">Inactive</option></select></label>
          <label>Low-stock alert at (blank = shop default)<input type="number" min="0" inputMode="numeric" value={supplyDraft.lowStockThreshold} onChange={(event) => setSupplyDraft({ ...supplyDraft, lowStockThreshold: event.target.value })} /></label>
          <label>Reason for correction<input value={supplyDraft.correctionReason} onChange={(event) => setSupplyDraft({ ...supplyDraft, correctionReason: event.target.value })} /></label>
          <p className="full-row hint">Bills already saved keep the price they were sold at. New bills dated on or after this date use the new price.</p>
          <button className="primary" disabled={!supplyDraft.correctionReason.trim()} onClick={() => void saveSupply(supply)}>Save price</button>
        </div>}
      </div>
    })}{supplies.length > 0 && !supplies.some(matches) && <p>No prices match this filter.</p>}</section>
  </>
}
