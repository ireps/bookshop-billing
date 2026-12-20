import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { repository } from '../../db/localRepository'
import { PartnerService } from '../../services/masterData'
import { sortByName } from '../../domain/alphabetFilter'
import { partnerFormSchema } from '../../forms/schemas'
import Field from '../../components/Field'
import DeleteButton from '../../components/DeleteButton'
import EditHistory from './EditHistory'
import { INITIAL_FORM_DEFAULTS, type FormDefaults, type Partner, type TabProps } from './usePartnersData'

type PartnerFormInput = z.input<typeof partnerFormSchema>
type PartnerFormOutput = z.output<typeof partnerFormSchema>

const emptyPartner = (defaults: FormDefaults): PartnerFormInput => ({
  name: '', partnerType: 'creator', share: defaults.share, contact: '', notes: '', active: 'true',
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
      contact: partner.contact, notes: partner.notes, active: String(partner.active) as 'true' | 'false',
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
    <section className="panel form-grid"><h2>{editingPartnerId ? 'Edit partner' : 'Add partner'}</h2>
      <Field label="Name" error={errors.name?.message}><input {...register('name')} /></Field>
      <Field label="Type" error={errors.partnerType?.message}><select {...register('partnerType')}><option value="creator">Creator</option><option value="publisher">Publisher</option><option value="mixed">Mixed</option></select></Field>
      <Field label="OnlyCartoons share (%)" error={errors.share?.message}><input type="number" min="0" max="100" step="0.01" {...register('share')} /></Field>
      <Field label="Contact" error={errors.contact?.message}><input {...register('contact')} /></Field>
      <Field label="Notes" error={errors.notes?.message}><input {...register('notes')} /></Field>
      <Field label="Active" error={errors.active?.message}><select {...register('active')}><option value="true">Active</option><option value="false">Inactive</option></select></Field>
      {editingPartnerId && <Field label="Reason for correction" error={reasonError}><input value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} /></Field>}
      <button className="primary" onClick={() => void handleSubmit(savePartner)()}>{editingPartnerId ? 'Save changes' : 'Save partner'}</button>
      {editingPartnerId && <button className="secondary" onClick={clearForm}>Cancel edit</button>}
    </section>
    <section className="list-panel"><h2>Partners</h2>{partners.length === 0 ? <p>No partners added.</p> : sortByName(partners, (partner) => partner.name).filter((partner) => shown(partner.name)).map((partner) => <div className="list-row" key={partner.id}><span><strong>{partner.name}</strong><small>{partner.partnerType} · {partner.active ? 'Active' : 'Inactive'}</small><EditHistory audits={audits} entityType="Partner" entityId={partner.id} /></span><button className="secondary" aria-label={`Edit ${partner.name}`} onClick={() => editPartner(partner)}>Edit</button><DeleteButton type="Partner" id={partner.id} name={partner.name} onError={setError} onDone={(done) => { if (editingPartnerId === partner.id) clearForm(); setMessage(done); void refresh() }} /></div>)}{partners.length > 0 && !partners.some((partner) => shown(partner.name)) && <p>No partners match this filter.</p>}</section>
  </>
}
