import { shareLabel } from '../../domain/shareBasis'
import { BookLink } from '../../components/EntityLinks'
import { useEffect, useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { repository } from '../../db/localRepository'
import { BookService } from '../../services/masterData'
import { todayLocal } from '../../domain/dates'
import { sortByName } from '../../domain/alphabetFilter'
import { bookFormSchema } from '../../forms/schemas'
import Field, { FormGrid } from '../../components/Field'
import RowMenu from '../../components/RowMenu'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../../components/ui/card'
import { Badge, StatusBadge } from '../../components/ui/badge'
import DeleteButton from '../../components/DeleteButton'
import EditHistory from './EditHistory'
import { AddPriceForm, PriceLine } from './PriceLines'
import TileColorPicker from './TileColorPicker'
import { draftFor, priceErrors, type SupplyDraft } from './priceDraft'
import type { Book, TabProps } from './usePartnersData'

type BookFormInput = z.input<typeof bookFormSchema>
type BookFormOutput = z.output<typeof bookFormSchema>

const EMPTY_BOOK: BookFormInput = { title: '', creatorPartnerId: '', isbn: '', edition: '', active: 'true', tileColor: '' }
const emptyPrice = () => ({ settlementPartnerId: '', mrp: '', salePrice: '', effectiveDate: todayLocal() })

/** Books and their prices on one tab: a book's prices sit under it, and books without a price stand out. */
export default function BooksTab({ data, refresh, shown, setMessage, setError, initialEditId = '', partnerId = '' }: TabProps & {
  initialEditId?: string
  /** On a partner's page: only the books they created or supply, and new books start with them as creator. */
  partnerId?: string
}) {
  const { partners, supplies, audits } = data
  const books = useMemo(() => partnerId
    ? data.books.filter((book) => book.creatorPartnerId === partnerId || data.supplies.some((supply) => supply.bookId === book.id && supply.settlementPartnerId === partnerId))
    : data.books, [data.books, data.supplies, partnerId])
  const blankBook = useMemo<BookFormInput>(() => ({ ...EMPTY_BOOK, creatorPartnerId: partnerId }), [partnerId])
  const { register, handleSubmit, reset, getValues, setValue, control, formState: { errors } } = useForm<BookFormInput, unknown, BookFormOutput>({
    resolver: zodResolver(bookFormSchema),
    defaultValues: { ...EMPTY_BOOK, creatorPartnerId: partnerId },
  })
  const tileColor = useWatch({ control, name: 'tileColor' })
  // On a partner's page the creator box starts on that partner once its options are there.
  useEffect(() => {
    if (partnerId && !getValues('creatorPartnerId') && partners.some((partner) => partner.id === partnerId)) setValue('creatorPartnerId', partnerId)
  }, [partnerId, partners, getValues, setValue])
  const [editingBookId, setEditingBookId] = useState('')
  const [showAdd, setShowAdd] = useState(false)
  const [correctionReason, setCorrectionReason] = useState('')
  const [reasonError, setReasonError] = useState('')
  // The first price of a new book; the supplier '' means the book's creator.
  const [price, setPrice] = useState(emptyPrice)
  const [priceFieldErrors, setPriceFieldErrors] = useState<Record<string, string>>({})
  const [onlyUnpriced, setOnlyUnpriced] = useState(false)
  const [addingPriceFor, setAddingPriceFor] = useState('')
  // A price line opened from the Creator catalogue starts open once the supplies have loaded.
  const [editingSupplyId, setEditingSupplyId] = useState(initialEditId)
  const [editedDraft, setEditedDraft] = useState<SupplyDraft>()
  const initialDraft = useMemo(() => {
    const supply = supplies.find((item) => item.id === initialEditId)
    return supply ? draftFor(supply) : undefined
  }, [initialEditId, supplies])
  const supplyDraft = editedDraft ?? (editingSupplyId === initialEditId ? initialDraft : undefined)

  const partnerName = (partnerId: string) => partners.find((partner) => partner.id === partnerId)?.name ?? ''
  const creatorName = (book: Book) => partnerName(book.creatorPartnerId)
  const linesOf = (book: Book) => sortByName(supplies.filter((supply) => supply.bookId === book.id), (supply) => partnerName(supply.settlementPartnerId))
  const unpriced = books.filter((book) => !supplies.some((supply) => supply.bookId === book.id))
  // The letter bar and search match the title, the creator or any supplier of the book.
  const matches = (book: Book) => {
    const suppliers = linesOf(book).map((supply) => partnerName(supply.settlementPartnerId))
    return [book.title, creatorName(book), ...suppliers].some((name, index, names) => shown(name, ...names.filter((_, other) => other !== index)))
  }
  const visibleBooks = sortByName(books, (book) => book.title)
    .filter(matches)
    .filter((book) => !onlyUnpriced || !supplies.some((supply) => supply.bookId === book.id) || book.id === addingPriceFor)
    // A line opened from the Creator catalogue stays visible whatever the filters.
    .concat(books.filter((book) => supplies.some((supply) => supply.id === editingSupplyId && supply.bookId === book.id)))
    .filter((book, index, list) => list.findIndex((item) => item.id === book.id) === index)

  function editBook(book: Book) {
    setEditingBookId(book.id)
    reset({ title: book.title, creatorPartnerId: book.creatorPartnerId, isbn: book.isbn, edition: book.edition, active: String(book.active) as 'true' | 'false', tileColor: book.tileColor ?? '' })
    setCorrectionReason(''); setReasonError(''); setPriceFieldErrors({})
    setError('')
    // The form may be below the list (on a partner's page): bring it into view.
    requestAnimationFrame(() => document.getElementById('book-form')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }))
  }

  function cancelBookEdit() {
    setEditingBookId(''); setCorrectionReason(''); setReasonError('')
    reset(blankBook)
  }

  async function saveBook(values: BookFormOutput) {
    setError(''); setMessage('')
    setReasonError('')
    // A new book's price is checked before anything is saved, so a wrong price never leaves a book without one.
    const withPrice = !editingBookId && (price.mrp.trim() !== '' || price.salePrice.trim() !== '')
    const checked = withPrice ? priceErrors({ ...price, settlementPartnerId: price.settlementPartnerId || values.creatorPartnerId }) : undefined
    setPriceFieldErrors(checked?.errors ?? {})
    if (checked && !checked.values) return
    try {
      const service = new BookService(repository)
      const existing = books.find((book) => book.id === editingBookId)
      if (editingBookId && !existing) throw new Error('Book not found')
      if (existing) await service.updateBook({ ...existing, ...values }, correctionReason.trim() || 'Book details edited')
      else {
        const book = await service.createBook(values)
        if (checked?.values) {
          try { await service.createSupply({ ...checked.values, bookId: book.id, active: true }) } catch (caught) {
            // The book exists now: clear the form so saving again does not add it twice.
            reset({ ...EMPTY_BOOK, creatorPartnerId: values.creatorPartnerId })
            setPrice({ ...emptyPrice(), settlementPartnerId: price.settlementPartnerId })
            setError(`${book.title} was saved, but its price was not: ${caught instanceof Error ? caught.message : 'unknown error'}. Add the price from the book’s entry below.`)
            await refresh()
            return
          }
        }
      }
      // The creator and supplier stay selected after saving, ready for the next book.
      reset({ ...EMPTY_BOOK, creatorPartnerId: values.creatorPartnerId })
      setPrice({ ...emptyPrice(), settlementPartnerId: price.settlementPartnerId })
      setEditingBookId(''); setCorrectionReason('')
      setMessage(existing ? 'Book updated.' : checked?.values ? 'Book and price saved.' : 'Book saved. It has no price yet, so it can’t be sold.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Book could not be saved') }
  }

  const bookCount = `${books.length} ${books.length === 1 ? 'book' : 'books'}`
  const addCard = <div id="book-form" className="grid scroll-mt-4">
    <Card>
      <CardHeader><CardTitle>{editingBookId ? 'Edit book' : 'Add book'}</CardTitle></CardHeader>
      <CardContent className="grid gap-5">
        <FormGrid>
          <Field label="Title" error={errors.title?.message}><input {...register('title')} /></Field>
          <Field label="Creator" error={errors.creatorPartnerId?.message}><select {...register('creatorPartnerId')}><option value="">Select creator</option>{sortByName(partners, (partner) => partner.name).map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></Field>
          <Field label="ISBN" error={errors.isbn?.message}><input {...register('isbn')} /></Field>
          <Field label="Edition" error={errors.edition?.message}><input {...register('edition')} /></Field>
          <TileColorPicker value={tileColor ?? ''} onChange={(color) => setValue('tileColor', color)} />
          {editingBookId && <Field label="Active" error={errors.active?.message}><select {...register('active')}><option value="true">Active</option><option value="false">Inactive</option></select></Field>}
          {editingBookId && <Field label="Note on this change (optional)" error={reasonError}><input value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} /></Field>}
        </FormGrid>
        {!editingBookId && <div className="grid gap-3">
          <div className="grid gap-1">
            <h3 className="text-sm font-semibold">Price</h3>
            <p className="text-sm text-muted-foreground">A book needs a price before it can be sold. Leave the MRP blank to add the price later.</p>
          </div>
          <FormGrid>
            <Field label="Supplier (who is paid)" error={priceFieldErrors.settlementPartnerId}>
              <select value={price.settlementPartnerId} onChange={(event) => setPrice((current) => ({ ...current, settlementPartnerId: event.target.value }))}>
                <option value="">Same as creator</option>
                {sortByName(partners, (partner) => partner.name).map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}
              </select>
            </Field>
            <Field label="MRP in rupees per copy" error={priceFieldErrors.mrp}><input type="number" min="0" step="0.01" value={price.mrp} onChange={(event) => setPrice((current) => ({ ...current, mrp: event.target.value }))} /></Field>
            <Field label="Sale price in rupees" error={priceFieldErrors.salePrice}><input type="number" min="0" step="0.01" value={price.salePrice} placeholder={price.mrp ? `Default ₹${(Number(price.mrp) * 0.9).toFixed(2)}` : 'Defaults to 10% off MRP'} onChange={(event) => setPrice((current) => ({ ...current, salePrice: event.target.value }))} /></Field>
            <Field label="Price applies from" hint="Bills dated before this keep the old price." error={priceFieldErrors.effectiveDate}><input type="date" value={price.effectiveDate} onChange={(event) => setPrice((current) => ({ ...current, effectiveDate: event.target.value }))} /></Field>
          </FormGrid>
          {(() => {
            const supplier = partners.find((partner) => partner.id === (price.settlementPartnerId || getValues('creatorPartnerId')))
            return supplier ? <p className="text-sm text-muted-foreground">OnlyCartoons share: {shareLabel(supplier)}, set on {supplier.name} in Partners.</p> : null
          })()}
        </div>}
      </CardContent>
      <CardFooter>
        {editingBookId && <Button variant="outline" onClick={cancelBookEdit}>Cancel edit</Button>}
        <Button onClick={() => void handleSubmit(saveBook)()}>{editingBookId ? 'Save changes' : 'Save book'}</Button>
      </CardFooter>
    </Card>
  </div>
  const listCard = <>
    <Card>
      <CardHeader>
        <div className="grid gap-1">
          <CardTitle>Books</CardTitle>
          <CardDescription>{bookCount} · {unpriced.length} without a price</CardDescription>
        </div>
      </CardHeader>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Show books">
        <Button size="sm" variant={onlyUnpriced ? 'outline' : 'default'} aria-pressed={!onlyUnpriced} onClick={() => setOnlyUnpriced(false)}>All books</Button>
        <Button size="sm" variant={onlyUnpriced ? 'default' : 'outline'} aria-pressed={onlyUnpriced} onClick={() => setOnlyUnpriced(true)}>Without a price ({unpriced.length})</Button>
      </div>
      {books.length === 0 && <p className="text-sm text-muted-foreground">No books added.</p>}
      <div className="grid gap-3">{visibleBooks.map((book) => {
        const lines = linesOf(book)
        return <div className="book-entry grid gap-3 border-t pt-4 first:border-t-0 first:pt-0" key={book.id}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="grid gap-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold"><BookLink bookId={book.id} title={book.title} /></h3>
                {lines.length === 0 && <Badge variant="warning">No price yet</Badge>}
                {!book.active && <StatusBadge status="inactive" />}
              </div>
              <p className="text-sm text-muted-foreground">{creatorName(book) || 'Unknown creator'}{book.edition ? ` · ${book.edition}` : ''}{book.isbn ? ` · ISBN ${book.isbn}` : ''}</p>
              <EditHistory audits={audits} entityType="Book" entityId={book.id} />
            </div>
            <div className="flex items-center gap-2">
              {addingPriceFor !== book.id && <Button size="sm" variant={lines.length ? 'outline' : 'default'} aria-label={`Add price for ${book.title}`} onClick={() => { setAddingPriceFor(book.id); setError('') }}>Add price</Button>}
              <Button size="sm" variant="outline" aria-label={`Edit ${book.title}`} onClick={() => editBook(book)}>Edit</Button>
              <RowMenu label={book.title}>
                <DeleteButton as="menu" type="Book" id={book.id} name={book.title} onError={setError} onDone={(done) => { if (editingBookId === book.id) cancelBookEdit(); setMessage(done); void refresh() }} />
              </RowMenu>
            </div>
          </div>
          {lines.map((supply) => <PriceLine key={supply.id} supply={supply} book={book} books={books} partners={partners} supplies={supplies} audits={audits}
            editing={editingSupplyId === supply.id} draft={editingSupplyId === supply.id ? supplyDraft : undefined}
            onEdit={() => { setEditingSupplyId(supply.id); setEditedDraft(draftFor(supply)); setError('') }}
            onCancel={() => { setEditingSupplyId(''); setEditedDraft(undefined) }}
            onDraft={(patch) => setEditedDraft((draft) => ({ ...(draft ?? supplyDraft!), ...patch }))}
            onMerged={(mergedId) => { if (editingSupplyId === mergedId) { setEditingSupplyId(''); setEditedDraft(undefined) } }}
            refresh={refresh} setMessage={setMessage} setError={setError} />)}
          {addingPriceFor === book.id && <AddPriceForm book={book} partners={partners} supplies={supplies} onDone={() => setAddingPriceFor('')}
            refresh={refresh} setMessage={setMessage} setError={setError} />}
        </div>
      })}</div>
      {books.length > 0 && visibleBooks.length === 0 && <p className="text-sm text-muted-foreground">{onlyUnpriced && unpriced.length === 0 ? 'Every book has a price.' : 'No books match this filter.'}</p>}
    </Card>
  </>
  // On a partner's page their books come first; the form to add one opens from a button (or when a book is edited).
  if (partnerId) return <>
    {listCard}
    {showAdd || editingBookId ? addCard : <div><Button variant="outline" className="h-12" onClick={() => setShowAdd(true)}><Plus aria-hidden />Add a book</Button></div>}
  </>
  return <>
    {addCard}
    {listCard}
  </>
}
