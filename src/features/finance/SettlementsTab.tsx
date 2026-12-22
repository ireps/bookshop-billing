import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import AlphabetFilter from '../../components/AlphabetFilter'
import DeleteButton from '../../components/DeleteButton'
import Field, { FormGrid } from '../../components/Field'
import RowMenu from '../../components/RowMenu'
import { Button } from '../../components/ui/button'
import { Card, CardFooter, CardHeader, CardTitle } from '../../components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { matchesAlphabetFilter, sortByName } from '../../domain/alphabetFilter'
import { todayLocal } from '../../domain/dates'
import { settlementFormSchema } from '../../forms/schemas'
import { repository } from '../../db/localRepository'
import { SettlementService } from '../../services/finance'
import type { FinanceData } from './useFinanceData'
import { auditsFor, money, type Rec, type TabProps } from './shared'

type SettlementInput = z.input<typeof settlementFormSchema>
type SettlementOutput = z.output<typeof settlementFormSchema>

const blankSettlement = (): SettlementInput => ({
  partnerId: '', direction: 'paid-to-partner', amount: '', paymentMode: 'cash', reference: '', businessDate: todayLocal(),
})

interface Props extends TabProps {
  data: Pick<FinanceData, 'settlements' | 'partners' | 'auditLogs' | 'partnerNames'>
  /** Opened from a partner's page: the new settlement starts with this partner. */
  initialPartnerId?: string
}

export default function SettlementsTab({ data, fairId, refresh, setMessage, setError, initialPartnerId = '' }: Props) {
  const { settlements, partners, auditLogs, partnerNames } = data
  const [editing, setEditing] = useState<Rec<'PartnerSettlement'> | null>(null)
  const [correctionReason, setCorrectionReason] = useState('')
  const [letter, setLetter] = useState('')
  const { register, handleSubmit, reset, getValues, setValue, formState: { errors } } = useForm<SettlementInput, unknown, SettlementOutput>({
    resolver: zodResolver(settlementFormSchema), defaultValues: { ...blankSettlement(), partnerId: initialPartnerId },
  })
  // The partner box can only show the partner once its option exists, so it is set again (once) when the partners load.
  const partnerApplied = useRef(false)
  useEffect(() => {
    if (partnerApplied.current || !initialPartnerId || !partners.some((partner) => partner.id === initialPartnerId)) return
    partnerApplied.current = true
    if (!getValues('partnerId') || getValues('partnerId') === initialPartnerId) setValue('partnerId', initialPartnerId)
  }, [initialPartnerId, partners, getValues, setValue])

  async function save(values: SettlementOutput) {
    setError(''); setMessage('')
    if (!editing && !fairId) return setError('Select a fair and partner')
    try {
      const input = {
        fairId: editing?.fairId ?? fairId,
        partnerId: values.partnerId, direction: values.direction, amountPaise: values.amountPaise,
        paymentMode: values.paymentMode, reference: values.reference, businessDate: values.businessDate,
      }
      if (editing) await new SettlementService(repository).update(editing.id, input, correctionReason)
      else await new SettlementService(repository).settle(input)
      setEditing(null); setCorrectionReason('')
      reset({ ...getValues(), amount: '', reference: '' })
      setMessage(editing ? 'Settlement updated.' : 'Settlement recorded.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Settlement could not be saved') }
  }

  function startEdit(settlement: Rec<'PartnerSettlement'>) {
    setEditing(settlement)
    setCorrectionReason('')
    reset({
      partnerId: settlement.partnerId, direction: settlement.direction, amount: (settlement.amountPaise / 100).toFixed(2),
      paymentMode: settlement.paymentMode, reference: settlement.reference, businessDate: settlement.businessDate,
    })
  }

  function cancelEdit() {
    setEditing(null)
    setCorrectionReason('')
    reset({ ...getValues(), amount: '', reference: '' })
  }


  const partnerName = (partnerId: string) => partnerNames.get(partnerId) ?? ''
  const shownSettlements = settlements.filter((settlement) => !fairId || settlement.fairId === fairId)
  const visibleSettlements = sortByName(shownSettlements, (settlement) => partnerName(settlement.partnerId)).filter((settlement) => matchesAlphabetFilter(partnerName(settlement.partnerId), letter))
  const actions = 'flex items-center justify-end gap-1'
  return <>
    <form noValidate onSubmit={(event) => { void handleSubmit(save)(event) }}>
      <Card>
        <CardHeader><CardTitle>{editing ? 'Edit settlement' : 'Record settlement'}</CardTitle></CardHeader>
        <FormGrid>
          <Field label="Partner" error={errors.partnerId?.message}><select {...register('partnerId')}><option value="">Select partner</option>{sortByName(partners, (partner) => partner.name).map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></Field>
          <Field label="Direction" error={errors.direction?.message}><select {...register('direction')}><option value="paid-to-partner">Paid to partner</option><option value="received-from-partner">Received from partner</option></select></Field>
          <Field label="Amount in rupees" error={errors.amount?.message}><input type="number" min="0.01" step="0.01" {...register('amount')} /></Field>
          <Field label="Payment method" error={errors.paymentMode?.message}><select {...register('paymentMode')}><option value="cash">Cash</option><option value="online">Online</option></select></Field>
          <Field label="Reference" error={errors.reference?.message}><input {...register('reference')} /></Field>
          <Field label="Settlement date" error={errors.businessDate?.message}><input type="date" {...register('businessDate')} /></Field>
          {editing && <Field label="Reason for correction"><input value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} /></Field>}
        </FormGrid>
        <CardFooter>
          {editing && <Button variant="outline" onClick={cancelEdit}>Cancel edit</Button>}
          <Button type="submit" disabled={Boolean(editing) && !correctionReason.trim()}>{editing ? 'Save changes' : 'Record settlement'}</Button>
        </CardFooter>
      </Card>
    </form>
    <Card>
      <CardHeader><CardTitle>Settlement ledger</CardTitle></CardHeader>
      <AlphabetFilter label="Partner first letter" value={letter} onChange={setLetter} />
      {visibleSettlements.length > 0 && <Table>
        <TableHeader><TableRow><TableHead>Partner</TableHead><TableHead>Date</TableHead><TableHead>Direction</TableHead><TableHead>Method</TableHead><TableHead className="text-right">Amount</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
        <TableBody>{visibleSettlements.map((settlement) => {
          const edits = auditsFor(auditLogs, 'PartnerSettlement', settlement.id, ['settlement-edited'])
          const name = `settlement with ${partnerNames.get(settlement.partnerId) ?? 'partner'} on ${settlement.businessDate}`
          return <TableRow key={settlement.id}>
            <TableCell><span className="font-medium">{partnerNames.get(settlement.partnerId) ?? 'Unknown partner'}</span>
              {edits.map((audit) => <span key={audit.id} className="block text-xs text-muted-foreground">Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</span>)}</TableCell>
            <TableCell className="whitespace-nowrap">{settlement.businessDate}</TableCell>
            <TableCell>{settlement.direction}</TableCell>
            <TableCell className="capitalize">{settlement.paymentMode}</TableCell>
            <TableCell className="text-right tabular-nums">{money(settlement.amountPaise)}</TableCell>
            <TableCell className="text-right whitespace-nowrap"><div className={actions}>
              <Button size="sm" variant="outline" onClick={() => startEdit(settlement)}>Edit</Button>
              <RowMenu label={name}>
                <DeleteButton as="menu" type="PartnerSettlement" id={settlement.id} name={name} onError={setError} onDone={(done) => { if (editing?.id === settlement.id) cancelEdit(); setMessage(done); void refresh() }} />
              </RowMenu>
            </div></TableCell>
          </TableRow>
        })}</TableBody>
      </Table>}
      {visibleSettlements.length === 0 && <p className="text-sm text-muted-foreground">No settlements match this filter.</p>}
    </Card>
  </>
}
