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
import EditHistory from './EditHistory'
import type { Supply, TabProps } from './usePartnersData'

type SupplyFormInput = z.input<typeof supplyFormSchema>
type SupplyFormOutput = z.output<typeof supplyFormSchema>

const emptySupply = (): SupplyFormInput => ({
  bookId: '', settlementPartnerId: '', mrp: '', salePrice: '', share: '50', effectiveDate: todayLocal(),
})

interface SupplyDraft {
  bookId: string; settlementPartnerId: string; mrp: string; salePrice: string
  storeShare: string; effectiveDate: string; active: boolean; lowStockThreshold: string; correctionReason: string
}

function draftFor(supply: Supply): SupplyDraft {
  const today = todayLocal()
  const prices = supplyPriceAtDate(supply, today)
  return {
    bookId: supply.bookId,
    settlementPartnerId: supply.settlementPartnerId,
    mrp: (prices.mrpPaise / 100).toFixed(2),
    salePrice: (prices.salePricePaise / 100).toFixed(2),
    storeShare: String(supply.storeShareBps / 100),
    effectiveDate: today < supply.effectiveDate ? supply.effectiveDate : today,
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
      await new BookService(repository).createSupply({ ...values, active: true })
      // The partner, book and share stay as they were; the prices and date start over.
      setValue('mrp', ''); setValue('salePrice', ''); setValue('effectiveDate', todayLocal())
      setMessage('Book supply saved.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Supply could not be saved') }
  }

  function chooseSupplyPartner(partnerId: string) {
    const partner = partners.find((item) => item.id === partnerId)
    if (partner) setValue('share', String(partner.defaultStoreShareBps / 100))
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
        storeShareBps: Math.round(Number(supplyDraft.storeShare) * 100),
        priceEffectiveDate: supplyDraft.effectiveDate,
        active: supplyDraft.active,
        lowStockThreshold: supplyDraft.lowStockThreshold.trim() === '' ? undefined : Number(supplyDraft.lowStockThreshold),
        correctionReason: supplyDraft.correctionReason,
      })
      setEditingSupplyId('')
      setSupplyDraft(undefined)
      setMessage('Supply updated.')
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Supply could not be updated')
    }
  }

  return <>
    <section className="panel form-grid"><h2>Add stock supply</h2>
      <Field label="Book" error={errors.bookId?.message}><select {...register('bookId')}><option value="">Select book</option>{sortByName(books, (book) => book.title).map((book) => <option value={book.id} key={book.id}>{book.title}</option>)}</select></Field>
      <Field label="Settlement partner" error={errors.settlementPartnerId?.message}><select {...register('settlementPartnerId', { onChange: (event) => chooseSupplyPartner(event.target.value) })}><option value="">Select partner</option>{sortByName(partners, (partner) => partner.name).map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></Field>
      <Field label="MRP in rupees per copy" error={errors.mrp?.message}><input type="number" min="0" step="0.01" {...register('mrp')} /></Field>
      <Field label="Sale price in rupees" error={errors.salePrice?.message}><input type="number" min="0" step="0.01" {...register('salePrice')} placeholder={mrp ? `Default ₹${(Number(mrp) * 0.9).toFixed(2)}` : 'Defaults to 10% off MRP'} /></Field>
      <Field label="OnlyCartoons share (%)" error={errors.share?.message}><input type="number" min="0" max="100" step="0.01" {...register('share')} /></Field>
      <Field label="Supply and prices effective from" error={errors.effectiveDate?.message}><input type="date" {...register('effectiveDate')} /></Field>
      <button className="primary" onClick={() => void handleSubmit(addSupply)()}>Save supply</button>
    </section>
    <section className="list-panel"><h2>Supplies</h2>{supplies.length === 0 ? <p>No supplies added.</p> : sortByName(supplies, (supply) => `${bookTitle(supply.bookId)} ${partnerName(supply.settlementPartnerId)}`).filter(matches).map((supply) => {
      const book = books.find((item) => item.id === supply.bookId)
      const partner = partners.find((item) => item.id === supply.settlementPartnerId)
      const prices = supplyPriceAtDate(supply, todayLocal())
      return <div className="supply-entry" key={supply.id}>
        <div className="supply-meta"><strong>{book?.title ?? 'Unknown book'} · {partner?.name ?? 'Unknown partner'} · MRP ₹{(prices.mrpPaise / 100).toFixed(2)} · Sale ₹{(prices.salePricePaise / 100).toFixed(2)}</strong><span>{supply.active ? 'Active' : 'Inactive'}</span><button className="secondary" onClick={() => editingSupplyId === supply.id ? setEditingSupplyId('') : editSupply(supply)}>{editingSupplyId === supply.id ? 'Cancel' : 'Edit supply'}</button></div>
        <EditHistory audits={audits} entityType="BookSupply" entityId={supply.id} />
        {editingSupplyId === supply.id && supplyDraft && <div className="form-grid supply-editor">
          <label>Book<select value={supplyDraft.bookId} onChange={(event) => setSupplyDraft({ ...supplyDraft, bookId: event.target.value })}>{sortByName(books, (item) => item.title).map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select></label>
          <label>Settlement partner<select value={supplyDraft.settlementPartnerId} onChange={(event) => setSupplyDraft({ ...supplyDraft, settlementPartnerId: event.target.value })}>{sortByName(partners, (item) => item.name).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
          <label>MRP (₹)<input type="number" min="0" step="0.01" value={supplyDraft.mrp} onChange={(event) => setSupplyDraft({ ...supplyDraft, mrp: event.target.value })} /></label>
          <label>Sale price (₹)<input type="number" min="0" step="0.01" value={supplyDraft.salePrice} onChange={(event) => setSupplyDraft({ ...supplyDraft, salePrice: event.target.value })} /></label>
          <label>OnlyCartoons share (%)<input type="number" min="0" max="100" step="0.01" value={supplyDraft.storeShare} onChange={(event) => setSupplyDraft({ ...supplyDraft, storeShare: event.target.value })} /></label>
          <label>Prices apply from<input type="date" value={supplyDraft.effectiveDate} onChange={(event) => setSupplyDraft({ ...supplyDraft, effectiveDate: event.target.value })} /></label>
          <label>Active<select value={supplyDraft.active ? 'yes' : 'no'} onChange={(event) => setSupplyDraft({ ...supplyDraft, active: event.target.value === 'yes' })}><option value="yes">Active</option><option value="no">Inactive</option></select></label>
          <label>Low-stock alert at (blank = shop default)<input type="number" min="0" inputMode="numeric" value={supplyDraft.lowStockThreshold} onChange={(event) => setSupplyDraft({ ...supplyDraft, lowStockThreshold: event.target.value })} /></label>
          <label>Reason for correction<input value={supplyDraft.correctionReason} onChange={(event) => setSupplyDraft({ ...supplyDraft, correctionReason: event.target.value })} /></label>
          <button className="primary" disabled={!supplyDraft.correctionReason.trim()} onClick={() => void saveSupply(supply)}>Save supply</button>
        </div>}
      </div>
    })}{supplies.length > 0 && !supplies.some(matches) && <p>No supplies match this filter.</p>}</section>
  </>
}
