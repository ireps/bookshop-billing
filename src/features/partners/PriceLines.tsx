import { shareLabel } from '../../domain/shareBasis'
import { useState } from 'react'
import { repository } from '../../db/localRepository'
import { BookService } from '../../services/masterData'
import { supplyPriceAtDate } from '../../domain/pricing'
import { todayLocal } from '../../domain/dates'
import { sortByName } from '../../domain/alphabetFilter'
import Field, { FormGrid } from '../../components/Field'
import RowMenu from '../../components/RowMenu'
import { Button } from '../../components/ui/button'
import { Alert } from '../../components/ui/alert'
import { CardFooter } from '../../components/ui/card'
import { StatusBadge } from '../../components/ui/badge'
import DeleteButton from '../../components/DeleteButton'
import EditHistory from './EditHistory'
import type { Book, Partner, Supply, TabProps } from './usePartnersData'
import { money, priceErrors, pricesAfter, replaceLaterLabel, type SupplyDraft } from './priceDraft'

type Messages = Pick<TabProps, 'refresh' | 'setMessage' | 'setError'>

/** One supplier's price line for a book: its dated prices, status, edit panel, merge offer and delete. */
export function PriceLine({ supply, book, books, partners, supplies, audits, editing, draft, onEdit, onCancel, onDraft, onMerged, refresh, setMessage, setError }: Messages & {
  supply: Supply; book: Book; books: Book[]; partners: Partner[]; supplies: Supply[]; audits: TabProps['data']['audits']
  editing: boolean; draft?: SupplyDraft; onEdit: () => void; onCancel: () => void; onDraft: (patch: Partial<SupplyDraft>) => void
  /** Called with the id of the line merged away, so an editor open on it can close. */
  onMerged: (mergedId: string) => void
}) {
  const partner = partners.find((item) => item.id === supply.settlementPartnerId)
  const prices = supplyPriceAtDate(supply, todayLocal())
  const name = `${book.title} · ${partner?.name ?? 'Unknown partner'}`
  const history = supply.priceHistory?.length ? supply.priceHistory : [{ effectiveDate: supply.effectiveDate, mrpPaise: supply.mrpPaise, salePricePaise: supply.salePricePaise ?? Math.floor(supply.mrpPaise * 0.9) }]
  const duplicates = supplies.filter((item) => item.id !== supply.id && item.bookId === supply.bookId && item.settlementPartnerId === supply.settlementPartnerId)

  async function save() {
    if (!draft) return
    setError(''); setMessage('')
    try {
      await new BookService(repository).updateSupply({
        supplyId: supply.id,
        bookId: draft.bookId,
        settlementPartnerId: draft.settlementPartnerId,
        mrpPaise: Math.round(Number(draft.mrp) * 100),
        salePricePaise: Math.round(Number(draft.salePrice) * 100),
        priceEffectiveDate: draft.effectiveDate,
        active: draft.active,
        lowStockThreshold: draft.lowStockThreshold.trim() === '' ? undefined : Number(draft.lowStockThreshold),
        correctionReason: draft.correctionReason,
        replaceLaterPrices: draft.replaceLater,
        partnerFixedPaise: draft.fixed.trim() === '' ? null : Math.round(Number(draft.fixed) * 100),
      })
      onCancel()
      setMessage('Price line updated.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Price line could not be updated') }
  }

  async function merge(other: Supply) {
    setError(''); setMessage('')
    try {
      await new BookService(repository).mergeSupplies(supply.id, other.id)
      onMerged(other.id)
      setMessage('Price lines merged.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Price lines could not be merged') }
  }

  return <div className="supply-entry grid gap-2 rounded-lg border bg-muted/30 p-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="grid gap-0.5">
        <p className="text-sm"><span className="text-muted-foreground">Supplier</span> <span className="font-medium">{partner?.name ?? 'Unknown partner'}</span></p>
        <p className="text-sm tabular-nums">MRP {money(prices.mrpPaise)} · Sale {money(prices.salePricePaise)}</p>
        {supply.partnerFixedPaise !== undefined && <p className="text-sm tabular-nums text-muted-foreground">{partner?.name ?? 'The supplier'} gets {money(supply.partnerFixedPaise)} per copy, whatever it sells for</p>}
      </div>
      <div className="flex items-center gap-2">
        <StatusBadge status={supply.active ? 'active' : 'inactive'} />
        <Button size="sm" variant="outline" onClick={editing ? onCancel : onEdit}>{editing ? 'Cancel' : 'Edit price'}</Button>
        <RowMenu label={name}>
          <DeleteButton as="menu" type="BookSupply" id={supply.id} name={name} onError={setError} onDone={(done) => { if (editing) onCancel(); setMessage(done); void refresh() }} />
        </RowMenu>
      </div>
    </div>
    {history.length > 1 && <ul className="price-history grid gap-0.5 text-sm text-muted-foreground tabular-nums">
      {history.map((price) => <li key={price.effectiveDate}>From {price.effectiveDate}: MRP {money(price.mrpPaise)} · Sale {money(price.salePricePaise)}</li>)}
    </ul>}
    {history.length === 1 && <p className="text-sm text-muted-foreground tabular-nums">From {history[0].effectiveDate}</p>}
    {duplicates.map((other) => <Alert variant="warning" className="flex flex-wrap items-center justify-between gap-2" key={other.id}>
      <span>This book has another price line from {partner?.name ?? 'this supplier'} (from {other.effectiveDate}, MRP {money(other.mrpPaise)}).</span>
      <Button size="sm" variant="outline" aria-label={`Merge the other ${name} line into this one`} onClick={() => void merge(other)}>Merge into this line</Button>
    </Alert>)}
    <EditHistory audits={audits} entityType="BookSupply" entityId={supply.id} />
    {editing && draft && <div className="supply-editor grid gap-4 rounded-lg border bg-card p-4">
      <FormGrid>
        <Field label="Book"><select value={draft.bookId} onChange={(event) => onDraft({ bookId: event.target.value })}>{sortByName(books, (item) => item.title).map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select></Field>
        <Field label="Supplier (who is paid)"><select value={draft.settlementPartnerId} onChange={(event) => onDraft({ settlementPartnerId: event.target.value })}>{sortByName(partners, (item) => item.name).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field>
        <Field label="MRP (₹)"><input type="number" min="0" step="0.01" value={draft.mrp} onChange={(event) => onDraft({ mrp: event.target.value })} /></Field>
        <Field label="Sale price (₹)"><input type="number" min="0" step="0.01" value={draft.salePrice} onChange={(event) => onDraft({ salePrice: event.target.value })} /></Field>
        <Field label="Price applies from (can be backdated)" hint="Bills dated before this keep the old price."><input type="date" value={draft.effectiveDate} onChange={(event) => onDraft({ effectiveDate: event.target.value })} /></Field>
        <Field label="Active"><select value={draft.active ? 'yes' : 'no'} onChange={(event) => onDraft({ active: event.target.value === 'yes' })}><option value="yes">Active</option><option value="no">Inactive</option></select></Field>
        <Field label="Fixed amount to the supplier per copy (₹)" hint={`Blank uses ${partner ? shareLabel(partner) : 'their %'} to OnlyCartoons. Filled in, the supplier gets exactly this per copy and OnlyCartoons keeps the rest.`}>
          <input type="number" min="0" step="0.01" inputMode="decimal" placeholder="Blank = their %" value={draft.fixed} onChange={(event) => onDraft({ fixed: event.target.value })} />
        </Field>
        <Field label="Low-stock alert at (blank = shop default)"><input type="number" min="0" inputMode="numeric" value={draft.lowStockThreshold} onChange={(event) => onDraft({ lowStockThreshold: event.target.value })} /></Field>
        <Field label="Reason for correction"><input value={draft.correctionReason} onChange={(event) => onDraft({ correctionReason: event.target.value })} /></Field>
      </FormGrid>
      {(() => {
        const later = pricesAfter(supply, draft.effectiveDate)
        return later.length > 0 && <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="size-5 accent-[var(--primary)]" checked={draft.replaceLater} onChange={(event) => onDraft({ replaceLater: event.target.checked })} />
          {replaceLaterLabel(later)}
        </label>
      })()}
      <p className="text-sm text-muted-foreground">Bills already saved keep the price they were sold at. New bills dated on or after this date use the new price.</p>
      <CardFooter><Button disabled={!draft.correctionReason.trim()} onClick={() => void save()}>Save price</Button></CardFooter>
    </div>}
  </div>
}

/** Adds a price to one book. The supplier starts as the book's creator; a publisher can be chosen instead. */
export function AddPriceForm({ book, partners, supplies, onDone, refresh, setMessage, setError }: Messages & {
  book: Book; partners: Partner[]; supplies: Supply[]; onDone: () => void
}) {
  const [values, setValues] = useState({ settlementPartnerId: book.creatorPartnerId, mrp: '', salePrice: '', effectiveDate: todayLocal() })
  const [replaceLater, setReplaceLater] = useState(true)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (patch: Partial<typeof values>) => setValues((current) => ({ ...current, ...patch }))
  const supplier = partners.find((item) => item.id === values.settlementPartnerId)
  const hasLine = supplies.some((item) => item.bookId === book.id && item.settlementPartnerId === values.settlementPartnerId)

  async function save() {
    setError(''); setMessage('')
    const checked = priceErrors(values)
    setErrors(checked.errors)
    if (!checked.values) return
    try {
      await new BookService(repository).createSupply({ ...checked.values, bookId: book.id, active: true, replaceLaterPrices: replaceLater })
      setMessage(hasLine ? `New price added to ${book.title} · ${supplier?.name ?? ''} from ${values.effectiveDate}.` : 'Price saved.')
      onDone()
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Price could not be saved') }
  }

  return <div className="grid gap-4 rounded-lg border bg-card p-4">
    <FormGrid>
      <Field label="Supplier (who is paid)" error={errors.settlementPartnerId}><select value={values.settlementPartnerId} onChange={(event) => set({ settlementPartnerId: event.target.value })}>{sortByName(partners, (item) => item.name).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field>
      <Field label="MRP in rupees per copy" error={errors.mrp}><input type="number" min="0" step="0.01" value={values.mrp} onChange={(event) => set({ mrp: event.target.value })} /></Field>
      <Field label="Sale price in rupees" error={errors.salePrice}><input type="number" min="0" step="0.01" value={values.salePrice} placeholder={values.mrp ? `Default ₹${(Number(values.mrp) * 0.9).toFixed(2)}` : 'Defaults to 10% off MRP'} onChange={(event) => set({ salePrice: event.target.value })} /></Field>
      <Field label="Price applies from" hint="Bills dated before this keep the old price." error={errors.effectiveDate}><input type="date" value={values.effectiveDate} onChange={(event) => set({ effectiveDate: event.target.value })} /></Field>
    </FormGrid>
    {(() => {
      const later = pricesAfter(supplies.find((item) => item.bookId === book.id && item.settlementPartnerId === values.settlementPartnerId), values.effectiveDate)
      return later.length > 0 && <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" className="size-5 accent-[var(--primary)]" checked={replaceLater} onChange={(event) => setReplaceLater(event.target.checked)} />
        {replaceLaterLabel(later)}
      </label>
    })()}
    <p className="text-sm text-muted-foreground">
      {supplier && <>OnlyCartoons share: {shareLabel(supplier)}, set on {supplier.name} in Partners.</>}
      {hasLine && <> This book already has a price from this supplier, so the new price is added to it from the date above. Bills before that date keep the old price.</>}
    </p>
    <CardFooter>
      <Button variant="outline" onClick={onDone}>Cancel</Button>
      <Button onClick={() => void save()}>Save price</Button>
    </CardFooter>
  </div>
}
