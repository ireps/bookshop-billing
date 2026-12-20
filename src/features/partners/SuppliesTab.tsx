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
import Field, { FormGrid } from '../../components/Field'
import RowMenu from '../../components/RowMenu'
import { Button } from '../../components/ui/button'
import { Alert } from '../../components/ui/alert'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '../../components/ui/card'
import { StatusBadge } from '../../components/ui/badge'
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
  const setDraft = (patch: Partial<SupplyDraft>) => setSupplyDraft((draft) => ({ ...(draft ?? supplyDraft!), ...patch }))
  const money = (paise: number) => `₹${(paise / 100).toFixed(2)}`
  return <>
    <Card>
      <CardHeader><CardTitle>Add a price</CardTitle></CardHeader>
      <CardContent>
        <FormGrid>
          <Field label="Book" error={errors.bookId?.message}><select {...register('bookId')}><option value="">Select book</option>{sortByName(books, (book) => book.title).map((book) => <option value={book.id} key={book.id}>{book.title}</option>)}</select></Field>
          <Field label="Supplier" error={errors.settlementPartnerId?.message}><select {...register('settlementPartnerId')}><option value="">Select partner</option>{sortByName(partners, (partner) => partner.name).map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></Field>
          <Field label="MRP in rupees per copy" error={errors.mrp?.message}><input type="number" min="0" step="0.01" {...register('mrp')} /></Field>
          <Field label="Sale price in rupees" error={errors.salePrice?.message}><input type="number" min="0" step="0.01" {...register('salePrice')} placeholder={mrp ? `Default ₹${(Number(mrp) * 0.9).toFixed(2)}` : 'Defaults to 10% off MRP'} /></Field>
          <Field label="Price applies from" error={errors.effectiveDate?.message}><input type="date" {...register('effectiveDate')} /></Field>
        </FormGrid>
        {(chosenPartner || hasLine) && <p className="text-sm text-muted-foreground">
          {chosenPartner && <>OnlyCartoons share: {chosenPartner.defaultStoreShareBps / 100}%, set on {chosenPartner.name} in Partners.</>}
          {hasLine && <> This book already has a price from this supplier, so the new price is added to it from the date above. Bills before that date keep the old price.</>}
        </p>}
      </CardContent>
      <CardFooter><Button onClick={() => void handleSubmit(addSupply)()}>Save price</Button></CardFooter>
    </Card>
    <Card>
      <CardHeader><CardTitle>Prices</CardTitle></CardHeader>
      {supplies.length === 0 ? <p className="text-sm text-muted-foreground">No prices added.</p> : <div className="divide-y">
        {sortByName(supplies, (supply) => `${bookTitle(supply.bookId)} ${partnerName(supply.settlementPartnerId)}`).filter(matches).map((supply) => {
          const book = books.find((item) => item.id === supply.bookId)
          const partner = partners.find((item) => item.id === supply.settlementPartnerId)
          const prices = supplyPriceAtDate(supply, todayLocal())
          const name = `${book?.title ?? 'Unknown book'} · ${partner?.name ?? 'Unknown partner'}`
          const history = supply.priceHistory?.length ? supply.priceHistory : [{ effectiveDate: supply.effectiveDate, mrpPaise: supply.mrpPaise, salePricePaise: supply.salePricePaise ?? Math.floor(supply.mrpPaise * 0.9) }]
          const duplicates = supplies.filter((item) => item.id !== supply.id && item.bookId === supply.bookId && item.settlementPartnerId === supply.settlementPartnerId)
          const isEditing = editingSupplyId === supply.id
          return <div className="supply-entry grid gap-3 py-4 first:pt-0 last:pb-0" key={supply.id}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="grid gap-1">
                <p className="font-medium">{name}</p>
                <p className="text-sm text-muted-foreground tabular-nums">MRP {money(prices.mrpPaise)} · Sale {money(prices.salePricePaise)}</p>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={supply.active ? 'active' : 'inactive'} />
                <Button size="sm" variant="outline" onClick={() => isEditing ? setEditingSupplyId('') : editSupply(supply)}>{isEditing ? 'Cancel' : 'Edit price'}</Button>
                <RowMenu label={name}>
                  <DeleteButton as="menu" type="BookSupply" id={supply.id} name={name} onError={setError} onDone={(done) => { if (isEditing) setEditingSupplyId(''); setMessage(done); void refresh() }} />
                </RowMenu>
              </div>
            </div>
            <ul className="price-history grid gap-0.5 text-sm text-muted-foreground tabular-nums">{history.map((price) => <li key={price.effectiveDate}>From {price.effectiveDate}: MRP {money(price.mrpPaise)} · Sale {money(price.salePricePaise)}</li>)}</ul>
            {duplicates.map((other) => <Alert variant="warning" className="flex flex-wrap items-center justify-between gap-2" key={other.id}>
              <span>This book has another price line from {partner?.name ?? 'this supplier'} (from {other.effectiveDate}, MRP ₹{(other.mrpPaise / 100).toFixed(2)}).</span>
              <Button size="sm" variant="outline" aria-label={`Merge the other ${name} line into this one`} onClick={() => void merge(supply, other)}>Merge into this line</Button>
            </Alert>)}
            <EditHistory audits={audits} entityType="BookSupply" entityId={supply.id} />
            {isEditing && supplyDraft && <div className="supply-editor grid gap-4 rounded-lg border bg-muted/30 p-4">
              <FormGrid>
                <Field label="Book"><select value={supplyDraft.bookId} onChange={(event) => setDraft({ bookId: event.target.value })}>{sortByName(books, (item) => item.title).map((item) => <option value={item.id} key={item.id}>{item.title}</option>)}</select></Field>
                <Field label="Supplier"><select value={supplyDraft.settlementPartnerId} onChange={(event) => setDraft({ settlementPartnerId: event.target.value })}>{sortByName(partners, (item) => item.name).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field>
                <Field label="MRP (₹)"><input type="number" min="0" step="0.01" value={supplyDraft.mrp} onChange={(event) => setDraft({ mrp: event.target.value })} /></Field>
                <Field label="Sale price (₹)"><input type="number" min="0" step="0.01" value={supplyDraft.salePrice} onChange={(event) => setDraft({ salePrice: event.target.value })} /></Field>
                <Field label="Price applies from (can be backdated)"><input type="date" value={supplyDraft.effectiveDate} onChange={(event) => setDraft({ effectiveDate: event.target.value })} /></Field>
                <Field label="Active"><select value={supplyDraft.active ? 'yes' : 'no'} onChange={(event) => setDraft({ active: event.target.value === 'yes' })}><option value="yes">Active</option><option value="no">Inactive</option></select></Field>
                <Field label="Low-stock alert at (blank = shop default)"><input type="number" min="0" inputMode="numeric" value={supplyDraft.lowStockThreshold} onChange={(event) => setDraft({ lowStockThreshold: event.target.value })} /></Field>
                <Field label="Reason for correction"><input value={supplyDraft.correctionReason} onChange={(event) => setDraft({ correctionReason: event.target.value })} /></Field>
              </FormGrid>
              <p className="text-sm text-muted-foreground">Bills already saved keep the price they were sold at. New bills dated on or after this date use the new price.</p>
              <CardFooter><Button disabled={!supplyDraft.correctionReason.trim()} onClick={() => void saveSupply(supply)}>Save price</Button></CardFooter>
            </div>}
          </div>
        })}
      </div>}
      {supplies.length > 0 && !supplies.some(matches) && <p className="text-sm text-muted-foreground">No prices match this filter.</p>}
    </Card>
  </>
}
