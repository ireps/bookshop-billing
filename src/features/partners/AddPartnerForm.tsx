import { useEffect, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { repository } from '../../db/localRepository'
import { PartnerService } from '../../services/masterData'
import { partnerFormSchema } from '../../forms/schemas'
import Field, { FormGrid } from '../../components/Field'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '../../components/ui/card'
import type { TabProps } from './usePartnersData'

type Input = z.input<typeof partnerFormSchema>
type Output = z.output<typeof partnerFormSchema>

/** A new partner: name, type and share are enough; the rest can be filled in on their page. */
export default function AddPartnerForm({ defaults, refresh, setMessage, setError, onCancel, onCreated }: TabProps & { onCancel: () => void; onCreated: (partnerId: string) => void }) {
  const { register, handleSubmit, getValues, setValue, formState: { errors } } = useForm<Input, unknown, Output>({
    resolver: zodResolver(partnerFormSchema),
    defaultValues: { name: '', partnerType: 'creator', share: defaults.share, contact: '', notes: '', active: 'true', member: false, shareBasis: 'mrp' },
  })

  // Settings may load after the form opens: take the shop's default share then, unless a share was already typed.
  const appliedShare = useRef(defaults.share)
  useEffect(() => {
    if (getValues('share') === appliedShare.current) setValue('share', defaults.share)
    appliedShare.current = defaults.share
  }, [defaults.share, getValues, setValue])

  async function save(values: Output) {
    setError(''); setMessage('')
    try {
      const created = await new PartnerService(repository).create(values)
      setMessage(`${created.name} added.`)
      await refresh()
      onCreated(created.id)
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Partner could not be saved') }
  }

  return <Card>
    <CardHeader><CardTitle>Add partner</CardTitle></CardHeader>
    <CardContent>
      <FormGrid>
        <Field label="Name" error={errors.name?.message}><input {...register('name')} autoFocus /></Field>
        <Field label="Type" error={errors.partnerType?.message}><select {...register('partnerType')}><option value="creator">Creator</option><option value="publisher">Publisher</option><option value="mixed">Creator and publisher</option></select></Field>
        <Field label="OnlyCartoons share (%)" error={errors.share?.message}><input type="number" min="0" max="100" step="0.01" inputMode="decimal" {...register('share')} /></Field>
        <Field label="OnlyCartoons share is taken on"><select {...register('shareBasis')}><option value="mrp">MRP (usual)</option><option value="sale">Sale price</option></select></Field>
        <Field label="Contact" error={errors.contact?.message}><input {...register('contact')} /></Field>
      </FormGrid>
    </CardContent>
    <CardFooter>
      <Button variant="outline" onClick={onCancel}>Cancel</Button>
      <Button onClick={() => void handleSubmit(save)()}>Save partner</Button>
    </CardFooter>
  </Card>
}
