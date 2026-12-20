import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import Field, { FormGrid } from '../../components/Field'
import { Alert } from '../../components/ui/alert'
import { Button } from '../../components/ui/button'
import { Card, CardFooter, CardHeader, CardTitle } from '../../components/ui/card'
import { todayLocal } from '../../domain/dates'
import { cashCheckFormSchema } from '../../forms/schemas'
import { repository } from '../../db/localRepository'
import { ReconciliationService } from '../../services/finance'
import { money, type Rec, type TabProps } from './shared'

type CashInput = z.input<typeof cashCheckFormSchema>
type CashOutput = z.output<typeof cashCheckFormSchema>

const blankCashCheck = (): CashInput => ({ businessDate: todayLocal(), openingFloat: '', physicalCash: '' })

const closingValues = (closing: Rec<'DailyClosing'>): CashInput => ({
  businessDate: closing.businessDate,
  openingFloat: (closing.openingFloatPaise / 100).toFixed(2),
  physicalCash: (closing.physicalClosingCashPaise / 100).toFixed(2),
})

interface Props extends TabProps {
  /** A closing picked for editing in the records list; null for a new one. */
  editing: Rec<'DailyClosing'> | null
  /** The last result (or the record being edited), kept by the parent because the form is re-created per edit. */
  result: Rec<'DailyClosing'> | null
  onResult: (closing: Rec<'DailyClosing'>) => void
  onEditingChange: (closing: Rec<'DailyClosing'> | null) => void
}

export default function CashCheckForm({ editing, result, onResult, onEditingChange, fairId, refresh, setMessage, setError }: Props) {
  const [correctionReason, setCorrectionReason] = useState('')
  const { register, handleSubmit, formState: { errors } } = useForm<CashInput, unknown, CashOutput>({
    resolver: zodResolver(cashCheckFormSchema), defaultValues: editing ? closingValues(editing) : blankCashCheck(),
  })

  async function save(values: CashOutput) {
    setError(''); setMessage('')
    if (!editing && !fairId) return setError('Select a fair')
    try {
      const input = { fairId: editing?.fairId ?? fairId, businessDate: values.businessDate, openingFloatPaise: values.openingFloatPaise }
      const reconciliation = new ReconciliationService(repository)
      const closing = editing
        ? await reconciliation.updateClosing(editing.id, input, values.physicalClosingCashPaise, correctionReason)
        : await reconciliation.closeDay({ ...input, reason: '' }, values.physicalClosingCashPaise)
      onResult(closing)
      onEditingChange(null); setCorrectionReason('')
      setMessage(closing.differencePaise === 0 ? 'Cash reconciles exactly.' : 'Cash has a difference to review.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Daily close could not be saved') }
  }

  return <form noValidate onSubmit={(event) => { void handleSubmit(save)(event) }}>
    <Card>
      <CardHeader><CardTitle>{editing ? 'Edit daily cash check' : 'Daily cash check'}</CardTitle></CardHeader>
      <FormGrid>
        <Field label="Cash check date" error={errors.businessDate?.message}><input type="date" {...register('businessDate')} /></Field>
        <Field label="Opening float (₹)" error={errors.openingFloat?.message}><input type="number" min="0" step="0.01" {...register('openingFloat')} /></Field>
        <Field label="Physical closing cash (₹)" error={errors.physicalCash?.message}><input type="number" min="0" step="0.01" {...register('physicalCash')} /></Field>
        {editing && <Field label="Reason for correction"><input value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} /></Field>}
      </FormGrid>
      {result && <Alert variant={result.differencePaise === 0 ? 'success' : 'warning'} className="tabular-nums">Expected {money(result.expectedClosingCashPaise)} · Difference {money(result.differencePaise)}</Alert>}
      <CardFooter>
        {editing && <Button variant="outline" onClick={() => { onEditingChange(null); setCorrectionReason('') }}>Cancel edit</Button>}
        <Button type="submit" disabled={Boolean(editing) && !correctionReason.trim()}>{editing ? 'Save changes' : 'Calculate and close day'}</Button>
      </CardFooter>
    </Card>
  </form>
}
