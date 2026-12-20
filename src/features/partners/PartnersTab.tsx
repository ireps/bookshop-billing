import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { repository } from '../../db/localRepository'
import { PartnerService } from '../../services/masterData'
import { sortByName } from '../../domain/alphabetFilter'
import { partnerFormSchema } from '../../forms/schemas'
import Field, { FormGrid } from '../../components/Field'
import RowMenu from '../../components/RowMenu'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '../../components/ui/card'
import { Badge, StatusBadge } from '../../components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import DeleteButton from '../../components/DeleteButton'
import EditHistory from './EditHistory'
import { INITIAL_FORM_DEFAULTS, type FormDefaults, type Partner, type TabProps } from './usePartnersData'

type PartnerFormInput = z.input<typeof partnerFormSchema>
type PartnerFormOutput = z.output<typeof partnerFormSchema>

const emptyPartner = (defaults: FormDefaults): PartnerFormInput => ({
  name: '', partnerType: 'creator', share: defaults.share, contact: '', notes: '', active: 'true', member: false,
})

export default function PartnersTab({ data, defaults, refresh, shown, setMessage, setError }: TabProps) {
  const { partners, audits } = data
  const { register, handleSubmit, reset, getValues, setValue, formState: { errors } } = useForm<PartnerFormInput, unknown, PartnerFormOutput>({
    resolver: zodResolver(partnerFormSchema),
    defaultValues: emptyPartner(defaults),
  })
  // The share starts from the shop default in Settings, but a value the user already typed stays.
  const appliedShare = useRef(INITIAL_FORM_DEFAULTS.share)
  useEffect(() => {
    if (getValues('share') === appliedShare.current) setValue('share', defaults.share)
    appliedShare.current = defaults.share
  }, [defaults.share, getValues, setValue])

  const [editingPartnerId, setEditingPartnerId] = useState('')
  const [correctionReason, setCorrectionReason] = useState('')
  const [reasonError, setReasonError] = useState('')

  function clearForm() {
    reset(emptyPartner(defaults))
    setEditingPartnerId(''); setCorrectionReason(''); setReasonError('')
  }

  function editPartner(partner: Partner) {
    setEditingPartnerId(partner.id)
    reset({
      name: partner.name, partnerType: partner.partnerType, share: String(partner.defaultStoreShareBps / 100),
      contact: partner.contact, notes: partner.notes, active: String(partner.active) as 'true' | 'false', member: partner.member ?? false,
    })
    setCorrectionReason(''); setReasonError('')
    setError('')
  }

  async function savePartner(values: PartnerFormOutput) {
    setError(''); setMessage('')
    if (editingPartnerId && !correctionReason.trim()) return setReasonError('Give a reason for the correction')
    setReasonError('')
    try {
      const service = new PartnerService(repository)
      const existing = partners.find((partner) => partner.id === editingPartnerId)
      if (editingPartnerId && !existing) throw new Error('Partner not found')
      if (existing) await service.update({ ...existing, ...values }, correctionReason)
      else await service.create(values)
      clearForm()
      setMessage(existing ? 'Partner updated.' : 'Partner saved.')
      await refresh()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Partner could not be saved')
    }
  }

  return <>
    <Card>
      <CardHeader><CardTitle>{editingPartnerId ? 'Edit partner' : 'Add partner'}</CardTitle></CardHeader>
      <CardContent>
        <FormGrid>
          <Field label="Name" error={errors.name?.message}><input {...register('name')} /></Field>
          <Field label="Type" error={errors.partnerType?.message}><select {...register('partnerType')}><option value="creator">Creator</option><option value="publisher">Publisher</option><option value="mixed">Mixed</option></select></Field>
          <Field label="OnlyCartoons share (%)" error={errors.share?.message}><input type="number" min="0" max="100" step="0.01" {...register('share')} /></Field>
          <Field label="Contact" error={errors.contact?.message}><input {...register('contact')} /></Field>
          <Field label="Notes" error={errors.notes?.message}><input {...register('notes')} /></Field>
          <Field label="Active" error={errors.active?.message}><select {...register('active')}><option value="true">Active</option><option value="false">Inactive</option></select></Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium sm:col-span-2">
            <input type="checkbox" className="size-4 accent-primary" {...register('member')} />
            OnlyCartoons member (shares the profit equally)
          </label>
          {editingPartnerId && <Field label="Reason for correction" error={reasonError}><input value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} /></Field>}
        </FormGrid>
      </CardContent>
      <CardFooter>
        {editingPartnerId && <Button variant="outline" onClick={clearForm}>Cancel edit</Button>}
        <Button onClick={() => void handleSubmit(savePartner)()}>{editingPartnerId ? 'Save changes' : 'Save partner'}</Button>
      </CardFooter>
    </Card>
    <Card>
      <CardHeader><CardTitle>Partners</CardTitle></CardHeader>
      {partners.length === 0 ? <p className="text-sm text-muted-foreground">No partners added.</p> : <Table>
        <TableHeader><TableRow><TableHead>Partner</TableHead><TableHead className="hidden sm:table-cell">Type</TableHead><TableHead className="hidden text-right sm:table-cell">Share</TableHead><TableHead>Status</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
        <TableBody>{sortByName(partners, (partner) => partner.name).filter((partner) => shown(partner.name)).map((partner) => <TableRow key={partner.id}>
          <TableCell><div className="flex flex-wrap items-center gap-2 font-medium">{partner.name}{partner.member && <Badge variant="secondary">Member</Badge>}</div>
            <div className="text-sm text-muted-foreground sm:hidden"><span className="capitalize">{partner.partnerType}</span> · {partner.defaultStoreShareBps / 100}% share</div><EditHistory audits={audits} entityType="Partner" entityId={partner.id} /></TableCell>
          <TableCell className="hidden capitalize sm:table-cell">{partner.partnerType}</TableCell>
          <TableCell className="hidden text-right tabular-nums sm:table-cell">{partner.defaultStoreShareBps / 100}%</TableCell>
          <TableCell><StatusBadge status={partner.active ? 'active' : 'inactive'} /></TableCell>
          <TableCell className="text-right whitespace-nowrap">
            <Button size="sm" variant="outline" aria-label={`Edit ${partner.name}`} onClick={() => editPartner(partner)}>Edit</Button>{' '}
            <RowMenu label={partner.name}>
              <DeleteButton as="menu" type="Partner" id={partner.id} name={partner.name} onError={setError} onDone={(done) => { if (editingPartnerId === partner.id) clearForm(); setMessage(done); void refresh() }} />
            </RowMenu>
          </TableCell>
        </TableRow>)}</TableBody>
      </Table>}
      {partners.length > 0 && !partners.some((partner) => shown(partner.name)) && <p className="text-sm text-muted-foreground">No partners match this filter.</p>}
    </Card>
  </>
}
