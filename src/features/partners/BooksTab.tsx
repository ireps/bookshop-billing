import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { repository } from '../../db/localRepository'
import { BookService } from '../../services/masterData'
import { sortByName } from '../../domain/alphabetFilter'
import { bookFormSchema } from '../../forms/schemas'
import Field from '../../components/Field'
import DeleteButton from '../../components/DeleteButton'
import EditHistory from './EditHistory'
import type { Book, TabProps } from './usePartnersData'

type BookFormInput = z.input<typeof bookFormSchema>
type BookFormOutput = z.output<typeof bookFormSchema>

const EMPTY_BOOK: BookFormInput = { title: '', creatorPartnerId: '', isbn: '', edition: '', active: 'true' }

export default function BooksTab({ data, refresh, shown, setMessage, setError }: TabProps) {
  const { partners, books, supplies, audits } = data
  const { register, handleSubmit, reset, formState: { errors } } = useForm<BookFormInput, unknown, BookFormOutput>({
    resolver: zodResolver(bookFormSchema),
    defaultValues: EMPTY_BOOK,
  })
  const [editingBookId, setEditingBookId] = useState('')
  const [correctionReason, setCorrectionReason] = useState('')
  const [reasonError, setReasonError] = useState('')
  const creatorName = (book: Book) => partners.find((partner) => partner.id === book.creatorPartnerId)?.name ?? ''

  function editBook(book: Book) {
    setEditingBookId(book.id)
    reset({ title: book.title, creatorPartnerId: book.creatorPartnerId, isbn: book.isbn, edition: book.edition, active: String(book.active) as 'true' | 'false' })
    setCorrectionReason(''); setReasonError('')
    setError('')
  }

  function cancelBookEdit() {
    setEditingBookId(''); setCorrectionReason(''); setReasonError('')
    reset(EMPTY_BOOK)
  }

  async function saveBook(values: BookFormOutput) {
    setError(''); setMessage('')
    if (editingBookId && !correctionReason.trim()) return setReasonError('Give a reason for the correction')
    setReasonError('')
    try {
      const service = new BookService(repository)
      const existing = books.find((book) => book.id === editingBookId)
      if (editingBookId && !existing) throw new Error('Book not found')
      if (existing) await service.updateBook({ ...existing, ...values }, correctionReason)
      else await service.createBook(values)
      // The creator stays selected after saving, as before.
      reset({ ...EMPTY_BOOK, creatorPartnerId: values.creatorPartnerId })
      setEditingBookId(''); setCorrectionReason('')
      setMessage(existing ? 'Book updated.' : 'Book saved.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Book could not be saved') }
  }

  return <>
    <section className="panel form-grid"><h2>{editingBookId ? 'Edit book' : 'Add book'}</h2>
      <Field label="Title" error={errors.title?.message}><input {...register('title')} /></Field>
      <Field label="Creator" error={errors.creatorPartnerId?.message}><select {...register('creatorPartnerId')}><option value="">Select creator</option>{sortByName(partners, (partner) => partner.name).map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></Field>
      <Field label="ISBN" error={errors.isbn?.message}><input {...register('isbn')} /></Field>
      <Field label="Edition" error={errors.edition?.message}><input {...register('edition')} /></Field>
      <Field label="Active" error={errors.active?.message}><select {...register('active')}><option value="true">Active</option><option value="false">Inactive</option></select></Field>
      {editingBookId && <Field label="Reason for correction" error={reasonError}><input value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} /></Field>}
      <button className="primary" onClick={() => void handleSubmit(saveBook)()}>{editingBookId ? 'Save changes' : 'Save book'}</button>
      {editingBookId && <button className="secondary" onClick={cancelBookEdit}>Cancel edit</button>}
    </section>
    <section className="list-panel"><h2>Books</h2>{books.length === 0 ? <p>No books added.</p> : sortByName(books, (book) => book.title).filter((book) => shown(book.title, creatorName(book))).map((book) => <div className="list-row" key={book.id}><span><strong>{book.title}</strong><small>{partners.find((partner) => partner.id === book.creatorPartnerId)?.name ?? 'Unknown creator'} · {book.edition || 'No edition'} · {book.active ? 'Active' : 'Inactive'}</small><small>{supplies.filter((supply) => supply.bookId === book.id).length} price lines</small><EditHistory audits={audits} entityType="Book" entityId={book.id} /></span><button className="secondary" onClick={() => editBook(book)}>Edit</button><DeleteButton type="Book" id={book.id} name={book.title} onError={setError} onDone={(done) => { if (editingBookId === book.id) cancelBookEdit(); setMessage(done); void refresh() }} /></div>)}{books.length > 0 && !books.some((book) => shown(book.title, creatorName(book))) && <p>No books match this filter.</p>}</section>
  </>
}
