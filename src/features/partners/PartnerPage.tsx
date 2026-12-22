import { shareLabel } from '../../domain/shareBasis'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { ArrowLeft, BookPlus, ClipboardList, FileText, Wallet } from 'lucide-react'
import { repository } from '../../db/localRepository'
import { PartnerService } from '../../services/masterData'
import { partnerFormSchema, percentToBps } from '../../forms/schemas'
import { useAppStore, type PartnerFocus } from '../../stores/appStore'
import Field, { FormGrid } from '../../components/Field'
import RowMenu from '../../components/RowMenu'
import DeleteButton from '../../components/DeleteButton'
import { Button } from '../../components/ui/button'
import { Badge, StatusBadge } from '../../components/ui/badge'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '../../components/ui/card'
import { cn } from '../../lib/utils'
import BooksTab from './BooksTab'
import EditHistory from './EditHistory'
import type { Partner, TabProps } from './usePartnersData'

type Input = z.input<typeof partnerFormSchema>
type Output = z.output<typeof partnerFormSchema>

const money = (paise: number) => `₹${(Math.abs(paise) / 100).toFixed(2)}`
const formValues = (partner: Partner): Input => ({
  name: partner.name, partnerType: partner.partnerType, share: String(partner.defaultStoreShareBps / 100),
  contact: partner.contact, notes: partner.notes, active: String(partner.active) as 'true' | 'false', member: partner.member ?? false, shareBasis: partner.shareBasis ?? 'mrp',
})

interface Props extends TabProps {
  partner: Partner
  balancePaise: number
  colorClass: string
  onBack: () => void
  onDeleted: () => void
}

/** One partner on one page: their details, their books with prices, and shortcuts to the work done for them. */
export default function PartnerPage(props: Props) {
  const { partner, balancePaise, colorClass, onBack, onDeleted, data, refresh, setMessage, setError } = props
  const openForPartner = useAppStore((state) => state.openForPartner)
  const { register, handleSubmit, reset, control, formState: { errors, isDirty } } = useForm<Input, unknown, Output>({
    resolver: zodResolver(partnerFormSchema),
    defaultValues: formValues(partner),
  })
  const share = useWatch({ control, name: 'share' })
  // Money changes need a reason for the edit history; contact, notes and the like do not.
  // Compared in basis points as the form saves them (33.3 × 100 is not exactly 3330 in floating point).
  const basis = useWatch({ control, name: 'shareBasis' })
  const shareChanged = percentToBps(share ?? '') !== partner.defaultStoreShareBps || (basis ?? 'mrp') !== (partner.shareBasis ?? 'mrp')
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState('')

  const supplies = data.supplies.filter((supply) => supply.settlementPartnerId === partner.id)
  const copies = supplies.reduce((sum, supply) => sum + Math.max(0, data.stock[supply.id] ?? 0), 0)
  const bookCount = data.books.filter((book) => book.creatorPartnerId === partner.id || supplies.some((supply) => supply.bookId === book.id)).length
  const open = (task: PartnerFocus['task']) => openForPartner({ partnerId: partner.id, name: partner.name, task })

  async function save(values: Output) {
    setError(''); setMessage(''); setReasonError('')
    if (shareChanged && !reason.trim()) return setReasonError('Give a reason for changing the share')
    try {
      await new PartnerService(repository).update({ ...partner, ...values }, shareChanged ? reason.trim() : 'Partner details edited')
      setMessage(`${values.name} updated.`)
      setReason('')
      reset(undefined, { keepValues: true })
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Partner could not be saved') }
  }

  const tasks: [PartnerFocus['task'], string, typeof BookPlus][] = [
    ['receive', 'Receive books', BookPlus], ['count', 'Count stock', ClipboardList], ['payment', 'Record payment', Wallet], ['statement', 'Statement', FileText],
  ]

  return <div className="grid gap-5">
    <div><Button variant="ghost" className="-ml-3" onClick={onBack}><ArrowLeft aria-hidden />All partners</Button></div>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <span aria-hidden className={cn('grid size-12 shrink-0 place-items-center rounded-full text-lg font-semibold text-white', colorClass)}>{partner.name.slice(0, 1).toUpperCase()}</span>
        <div className="grid gap-1">
          <h2 className="text-xl font-semibold">{partner.name}</h2>
          <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            <span className="capitalize">{partner.partnerType}</span>
            <span>· {shareLabel(partner)} to OnlyCartoons</span>
            {partner.member && <Badge variant="secondary">Member</Badge>}
            {!partner.active && <StatusBadge status="inactive" />}
          </div>
        </div>
      </div>
      <RowMenu label={partner.name}>
        <DeleteButton as="menu" type="Partner" id={partner.id} name={partner.name} onError={setError} onDone={(done) => { setMessage(done); onDeleted(); void refresh() }} />
      </RowMenu>
    </div>

    <dl className="grid grid-cols-3 gap-3">
      {[['Books', String(bookCount)], ['Copies in stock', String(copies)],
        ['Balance', balancePaise === 0 ? 'Settled' : balancePaise > 0 ? `Owed ${money(balancePaise)}` : `Owes ${money(balancePaise)}`]].map(([label, value]) =>
        <div key={label} className="grid gap-0.5 rounded-lg border bg-card p-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>)}
    </dl>

    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label={`Work for ${partner.name}`}>
      {tasks.map(([task, label, Icon]) => <Button key={task} variant="outline" className="h-12" onClick={() => open(task)}><Icon aria-hidden />{label}</Button>)}
    </div>

    <section aria-label="Details">
      <Card>
        <CardHeader><CardTitle>Details</CardTitle></CardHeader>
        <CardContent className="grid gap-4">
          <FormGrid>
            <Field label="Name" error={errors.name?.message}><input {...register('name')} /></Field>
            <Field label="Type" error={errors.partnerType?.message}><select {...register('partnerType')}><option value="creator">Creator</option><option value="publisher">Publisher</option><option value="mixed">Creator and publisher</option></select></Field>
            <Field label="OnlyCartoons share (%)" error={errors.share?.message}><input type="number" min="0" max="100" step="0.01" inputMode="decimal" {...register('share')} /></Field>
            <Field label="OnlyCartoons share is taken on" hint={basis === 'sale' ? 'A % of the price each book sold for.' : 'A % of each book’s MRP; the partner gets the rest of the sale price.'}>
              <select {...register('shareBasis')}><option value="mrp">MRP (usual)</option><option value="sale">Sale price</option></select>
            </Field>
            <Field label="Contact" error={errors.contact?.message}><input {...register('contact')} /></Field>
            <Field label="Notes" error={errors.notes?.message}><input {...register('notes')} /></Field>
            <Field label="Status" error={errors.active?.message}><select {...register('active')}><option value="true">Active</option><option value="false">Inactive (hidden from Sales and Receive)</option></select></Field>
            <label className="flex min-h-11 items-center gap-3 text-sm font-medium sm:col-span-2">
              <input type="checkbox" className="size-5 accent-primary" {...register('member')} />
              OnlyCartoons member (shares the profit equally)
            </label>
            {shareChanged && <Field label="Reason for changing the share" error={reasonError} hint="New bills use the new share; saved bills keep theirs."><input value={reason} onChange={(event) => setReason(event.target.value)} /></Field>}
          </FormGrid>
          <EditHistory audits={data.audits} entityType="Partner" entityId={partner.id} />
        </CardContent>
        <CardFooter>
          {isDirty && <Button variant="outline" onClick={() => { reset(formValues(partner)); setReason(''); setReasonError('') }}>Undo changes</Button>}
          <Button onClick={() => void handleSubmit(save)()}>Save details</Button>
        </CardFooter>
      </Card>
    </section>

    <section aria-label="Books" className="grid gap-4">
      <BooksTab {...props} partnerId={partner.id} />
    </section>
  </div>
}
