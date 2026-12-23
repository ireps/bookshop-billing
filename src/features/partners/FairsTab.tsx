import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { repository } from '../../db/localRepository'
import { FairService } from '../../services/masterData'
import { todayLocal } from '../../domain/dates'
import { sortByName } from '../../domain/alphabetFilter'
import { fairFormSchema } from '../../forms/schemas'
import Field, { FormGrid } from '../../components/Field'
import RowMenu from '../../components/RowMenu'
import { Plus } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '../../components/ui/card'
import { StatusBadge } from '../../components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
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
  // The form for a new fair opens from a button; with no fairs yet it is open from the start.
  const [adding, setAdding] = useState(false)
  const showForm = adding || (data.loaded === true && fairs.length === 0)
  const [fairDraft, setFairDraft] = useState<FairDraft>()
  const [fairCorrectionReason, setFairCorrectionReason] = useState('')

  async function addFair(values: FairFormOutput) {
    setError(''); setMessage('')
    try {
      await new FairService(repository).create({ ...values, status: 'active' })
      reset(emptyFair(defaults))
      setAdding(false)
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

  const set = (patch: Partial<FairDraft>) => setFairDraft((draft) => draft && { ...draft, ...patch })
  return <>
    {showForm && <Card>
      <CardHeader><CardTitle>Create fair</CardTitle></CardHeader>
      <CardContent>
        <FormGrid>
          <Field label="Name" error={errors.name?.message}><input {...register('name')} /></Field>
          <Field label="Location" error={errors.location?.message}><input {...register('location')} /></Field>
          <Field label="Bill books / series (comma separated)" error={errors.billBooks?.message}><input {...register('billBooks')} placeholder="A, B, Online" /></Field>
          <Field label="Default discount (%)" error={errors.defaultDiscount?.message}><input type="number" min="0" max="100" step="0.01" {...register('defaultDiscount')} /></Field>
          <Field label="Start date" error={errors.startDate?.message}><input type="date" {...register('startDate')} /></Field>
          <Field label="End date" error={errors.endDate?.message}><input type="date" {...register('endDate')} /></Field>
        </FormGrid>
      </CardContent>
      <CardFooter>
        {fairs.length > 0 && <Button variant="outline" onClick={() => { setAdding(false); reset(emptyFair(defaults)) }}>Cancel</Button>}
        <Button onClick={() => void handleSubmit(addFair)()}>Save fair</Button>
      </CardFooter>
    </Card>}
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>Fairs</CardTitle>
        {!showForm && <Button onClick={() => setAdding(true)}><Plus aria-hidden />Add a fair</Button>}
      </CardHeader>
      {fairs.length === 0 ? <p className="text-sm text-muted-foreground">No fairs added.</p> : <Table>
        <TableHeader><TableRow><TableHead>Fair</TableHead><TableHead>Dates</TableHead><TableHead>Bill books</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
        <TableBody>{sortByName(fairs, (fair) => fair.name).filter((fair) => shown(fair.name)).map((fair) => {
          const editing = editingFairId === fair.id && fairDraft
          if (editing) return <TableRow key={fair.id} className="editing hover:bg-transparent"><TableCell colSpan={5} className="p-4">
            <div className="grid gap-4">
              <FormGrid>
                <Field label="Name"><input value={fairDraft.name} onChange={(event) => set({ name: event.target.value })} /></Field>
                <Field label="Location"><input value={fairDraft.location} onChange={(event) => set({ location: event.target.value })} /></Field>
                <Field label="Start date"><input type="date" value={fairDraft.startDate} onChange={(event) => set({ startDate: event.target.value })} /></Field>
                <Field label="End date"><input type="date" value={fairDraft.endDate} onChange={(event) => set({ endDate: event.target.value })} /></Field>
                <Field label="Status"><select value={fairDraft.status} onChange={(event) => set({ status: event.target.value as 'active' | 'closed' })}><option value="active">Active</option><option value="closed">Closed</option></select></Field>
                <Field label="Default discount (%)"><input type="number" min="0" max="100" step="0.01" value={fairDraft.defaultDiscount} onChange={(event) => set({ defaultDiscount: event.target.value })} /></Field>
                <Field label="Bill books / series"><input value={fairDraft.billBooks} onChange={(event) => set({ billBooks: event.target.value })} /></Field>
                <Field label="Reason for correction"><input value={fairCorrectionReason} onChange={(event) => setFairCorrectionReason(event.target.value)} /></Field>
              </FormGrid>
              <CardFooter>
                <Button variant="outline" onClick={cancelFairEdit}>Cancel</Button>
                <Button disabled={!fairCorrectionReason.trim()} onClick={() => void saveFair(fair)}>Save fair</Button>
              </CardFooter>
            </div>
          </TableCell></TableRow>
          return <TableRow key={fair.id}>
            <TableCell><div className="font-medium">{fair.name}</div><div className="text-sm text-muted-foreground">{fair.location}</div><EditHistory audits={audits} entityType="Fair" entityId={fair.id} /></TableCell>
            <TableCell className="whitespace-nowrap tabular-nums">{fair.startDate} – {fair.endDate}</TableCell>
            <TableCell>{fair.billBooks.join(', ')}</TableCell>
            <TableCell><StatusBadge status={fair.status} /></TableCell>
            <TableCell className="text-right whitespace-nowrap">
              <Button size="sm" variant="outline" onClick={() => editFair(fair)}>Edit fair</Button>{' '}
              <RowMenu label={fair.name}>
                <DeleteButton as="menu" type="Fair" id={fair.id} name={fair.name} onError={setError} onDone={(done) => { if (editingFairId === fair.id) cancelFairEdit(); setMessage(done); void refresh() }} />
              </RowMenu>
            </TableCell>
          </TableRow>
        })}</TableBody>
      </Table>}
      {fairs.length > 0 && !fairs.some((fair) => shown(fair.name)) && <p className="text-sm text-muted-foreground">No fairs match this filter.</p>}
    </Card>
  </>
}
