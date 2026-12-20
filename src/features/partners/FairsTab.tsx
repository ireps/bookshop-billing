import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { repository } from '../../db/localRepository'
import { FairService } from '../../services/masterData'
import { todayLocal } from '../../domain/dates'
import { sortByName } from '../../domain/alphabetFilter'
import { fairFormSchema } from '../../forms/schemas'
import Field from '../../components/Field'
import DeleteButton from '../../components/DeleteButton'
import EditHistory from './EditHistory'
import { INITIAL_FORM_DEFAULTS, type Fair, type FormDefaults, type TabProps } from './usePartnersData'

type FairFormInput = z.input<typeof fairFormSchema>
type FairFormOutput = z.output<typeof fairFormSchema>

const emptyFair = (defaults: FormDefaults): FairFormInput => ({
  name: '', location: '', billBooks: 'A', startDate: todayLocal(), endDate: todayLocal(), defaultDiscount: defaults.discount,
})

interface FairDraft { name: string; location: string; startDate: string; endDate: string; status: 'active' | 'closed'; defaultDiscount: string; billBooks: string }

export default function FairsTab({ data, defaults, refresh, shown, setMessage, setError }: TabProps) {
  const { fairs, audits } = data
  const { register, handleSubmit, reset, getValues, setValue, formState: { errors } } = useForm<FairFormInput, unknown, FairFormOutput>({
    resolver: zodResolver(fairFormSchema),
    defaultValues: emptyFair(defaults),
  })
  // The discount starts from the shop default in Settings, but a value the user already typed stays.
  const appliedDiscount = useRef(INITIAL_FORM_DEFAULTS.discount)
  useEffect(() => {
    if (getValues('defaultDiscount') === appliedDiscount.current) setValue('defaultDiscount', defaults.discount)
    appliedDiscount.current = defaults.discount
  }, [defaults.discount, getValues, setValue])

  const [editingFairId, setEditingFairId] = useState('')
  const [fairDraft, setFairDraft] = useState<FairDraft>()
  const [fairCorrectionReason, setFairCorrectionReason] = useState('')

  async function addFair(values: FairFormOutput) {
    setError(''); setMessage('')
    try {
      await new FairService(repository).create({ ...values, status: 'active' })
      reset(emptyFair(defaults))
      setMessage('Fair saved.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Fair could not be saved') }
  }

  function editFair(fair: Fair) {
    setEditingFairId(fair.id)
    setFairDraft({
      name: fair.name, location: fair.location, startDate: fair.startDate, endDate: fair.endDate,
      status: fair.status, defaultDiscount: String(fair.defaultDiscountBps / 100), billBooks: fair.billBooks.join(', '),
    })
    setFairCorrectionReason('')
    setError('')
  }

  async function saveFair(fair: Fair) {
    if (!fairDraft) return
    const billBooks = [...new Set(fairDraft.billBooks.split(',').map((code) => code.trim()).filter(Boolean))]
    if (!billBooks.length) {
      setMessage('Keep at least one bill book series for each fair.')
      return
    }
    setError(''); setMessage('')
    try {
      await new FairService(repository).update({
        ...fair, name: fairDraft.name.trim(), location: fairDraft.location.trim(),
        startDate: fairDraft.startDate, endDate: fairDraft.endDate, status: fairDraft.status,
        defaultDiscountBps: Math.round(Number(fairDraft.defaultDiscount) * 100), billBooks,
      }, fairCorrectionReason)
      setEditingFairId(''); setFairDraft(undefined); setFairCorrectionReason('')
      setMessage(`Fair ${fairDraft.name} updated.`)
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Fair could not be updated') }
  }

  function cancelFairEdit() {
    setEditingFairId(''); setFairDraft(undefined); setFairCorrectionReason('')
  }

  return <>
    <section className="panel form-grid"><h2>Create fair</h2>
      <Field label="Name" error={errors.name?.message}><input {...register('name')} /></Field>
      <Field label="Location" error={errors.location?.message}><input {...register('location')} /></Field>
      <Field label="Bill books / series (comma separated)" error={errors.billBooks?.message}><input {...register('billBooks')} placeholder="A, B, Online" /></Field>
      <Field label="Start date" error={errors.startDate?.message}><input type="date" {...register('startDate')} /></Field>
      <Field label="End date" error={errors.endDate?.message}><input type="date" {...register('endDate')} /></Field>
      <Field label="Default discount (%)" error={errors.defaultDiscount?.message}><input type="number" min="0" max="100" step="0.01" {...register('defaultDiscount')} /></Field>
      <button className="primary" onClick={() => void handleSubmit(addFair)()}>Save fair</button>
    </section>
    <section className="list-panel"><h2>Fairs</h2>{fairs.length === 0 ? <p>No fairs added.</p> : sortByName(fairs, (fair) => fair.name).filter((fair) => shown(fair.name)).map((fair) => {
      const editing = editingFairId === fair.id && fairDraft
      return <div className={`fair-row${editing ? ' editing' : ''}`} key={fair.id}>
        {editing ? <>
          <label>Name<input value={fairDraft.name} onChange={(event) => setFairDraft({ ...fairDraft, name: event.target.value })} /></label>
          <label>Location<input value={fairDraft.location} onChange={(event) => setFairDraft({ ...fairDraft, location: event.target.value })} /></label>
          <label>Start date<input type="date" value={fairDraft.startDate} onChange={(event) => setFairDraft({ ...fairDraft, startDate: event.target.value })} /></label>
          <label>End date<input type="date" value={fairDraft.endDate} onChange={(event) => setFairDraft({ ...fairDraft, endDate: event.target.value })} /></label>
          <label>Status<select value={fairDraft.status} onChange={(event) => setFairDraft({ ...fairDraft, status: event.target.value as 'active' | 'closed' })}><option value="active">Active</option><option value="closed">Closed</option></select></label>
          <label>Default discount (%)<input type="number" min="0" max="100" step="0.01" value={fairDraft.defaultDiscount} onChange={(event) => setFairDraft({ ...fairDraft, defaultDiscount: event.target.value })} /></label>
          <label>Bill books / series<input value={fairDraft.billBooks} onChange={(event) => setFairDraft({ ...fairDraft, billBooks: event.target.value })} /></label>
          <label>Reason for correction<input value={fairCorrectionReason} onChange={(event) => setFairCorrectionReason(event.target.value)} /></label>
          <button className="primary" disabled={!fairCorrectionReason.trim()} onClick={() => void saveFair(fair)}>Save fair</button>
          <button className="secondary" onClick={cancelFairEdit}>Cancel</button>
        </> : <>
          <div><strong>{fair.name}</strong><small>{fair.startDate} – {fair.endDate} · {fair.status} · {fair.billBooks.join(', ')}</small><EditHistory audits={audits} entityType="Fair" entityId={fair.id} /></div>
          <span>{fair.location}</span>
          <button className="secondary" onClick={() => editFair(fair)}>Edit fair</button>
          <DeleteButton type="Fair" id={fair.id} name={fair.name} onError={setError} onDone={(done) => { if (editingFairId === fair.id) cancelFairEdit(); setMessage(done); void refresh() }} />
        </>}
      </div>
    })}{fairs.length > 0 && !fairs.some((fair) => shown(fair.name)) && <p>No fairs match this filter.</p>}</section>
  </>
}
