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
import CashCheckForm from './CashCheckForm'
import type { FinanceData } from './useFinanceData'
import { auditsFor, money, type Rec, type TabProps } from './shared'

type SettlementInput = z.input<typeof settlementFormSchema>
type SettlementOutput = z.output<typeof settlementFormSchema>

const blankSettlement = (): SettlementInput => ({
  partnerId: '', direction: 'paid-to-partner', amount: '', paymentMode: 'cash', reference: '', businessDate: todayLocal(),
})

interface Props extends TabProps {
  data: Pick<FinanceData, 'settlements' | 'partners' | 'dailyClosings' | 'auditLogs' | 'fairNames' | 'partnerNames'>
  /** Editing a daily closing switches the Active fair to that closing's fair. */
  setFairId: (fairId: string) => void
  /** Opened from a partner's page: the new settlement starts with this partner. */
  initialPartnerId?: string
}

export default function SettlementsTab({ data, fairId, setFairId, refresh, setMessage, setError, initialPartnerId = '' }: Props) {
  const { settlements, partners, dailyClosings, auditLogs, fairNames, partnerNames } = data
  const [editing, setEditing] = useState<Rec<'PartnerSettlement'> | null>(null)
  const [correctionReason, setCorrectionReason] = useState('')
  const [editingClosing, setEditingClosing] = useState<Rec<'DailyClosing'> | null>(null)
  const [closingResult, setClosingResult] = useState<Rec<'DailyClosing'> | null>(null)
  const [letter, setLetter] = useState('')
  const [closingLetter, setClosingLetter] = useState('')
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

  function startClosingEdit(closing: Rec<'DailyClosing'>) {
    setFairId(closing.fairId)
    setEditingClosing(closing)
    setClosingResult(closing)
  }

  const partnerName = (partnerId: string) => partnerNames.get(partnerId) ?? ''
  const closingName = (closing: Rec<'DailyClosing'>) => fairNames.get(closing.fairId) ?? ''
  const shownSettlements = settlements.filter((settlement) => !fairId || settlement.fairId === fairId)
  const shownClosings = dailyClosings.filter((closing) => !fairId || closing.fairId === fairId)
  const visibleSettlements = sortByName(shownSettlements, (settlement) => partnerName(settlement.partnerId)).filter((settlement) => matchesAlphabetFilter(partnerName(settlement.partnerId), letter))
  const visibleClosings = sortByName(shownClosings, (closing) => `${closingName(closing)} ${closing.businessDate}`).filter((closing) => matchesAlphabetFilter(closingName(closing), closingLetter))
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
    <CashCheckForm key={editingClosing?.id ?? 'new'} editing={editingClosing} onEditingChange={setEditingClosing}
      result={closingResult} onResult={setClosingResult}
      fairId={fairId} refresh={refresh} setMessage={setMessage} setError={setError} />
    <Card>
      <CardHeader><CardTitle>Daily closing records</CardTitle></CardHeader>
      <AlphabetFilter label="Fair first letter" value={closingLetter} onChange={setClosingLetter} />
      {visibleClosings.length > 0 && <Table>
        <TableHeader><TableRow><TableHead>Fair</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Expected</TableHead><TableHead className="text-right">Physical</TableHead><TableHead className="text-right">Difference</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
        <TableBody>{visibleClosings.map((closing) => {
          const edits = auditsFor(auditLogs, 'DailyClosing', closing.id, ['daily-closing-edited'])
          const name = `cash check of ${closing.businessDate}`
          return <TableRow key={closing.id}>
            <TableCell><span className="font-medium">{fairNames.get(closing.fairId) ?? 'Unknown fair'}</span>
              {edits.map((audit) => <span key={audit.id} className="block text-xs text-muted-foreground">Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</span>)}</TableCell>
            <TableCell className="whitespace-nowrap">{closing.businessDate}</TableCell>
            <TableCell className="text-right tabular-nums">{money(closing.expectedClosingCashPaise)}</TableCell>
            <TableCell className="text-right tabular-nums">{money(closing.physicalClosingCashPaise)}</TableCell>
            <TableCell className="text-right tabular-nums">{money(closing.differencePaise)}</TableCell>
            <TableCell className="text-right whitespace-nowrap"><div className={actions}>
              <Button size="sm" variant="outline" onClick={() => startClosingEdit(closing)}>Edit</Button>
              <RowMenu label={name}>
                <DeleteButton as="menu" type="DailyClosing" id={closing.id} name={name} onError={setError} onDone={(done) => { if (editingClosing?.id === closing.id) setEditingClosing(null); if (closingResult?.id === closing.id) setClosingResult(null); setMessage(done); void refresh() }} />
              </RowMenu>
            </div></TableCell>
          </TableRow>
        })}</TableBody>
      </Table>}
      {visibleClosings.length === 0 && <p className="text-sm text-muted-foreground">No daily closings match this filter.</p>}
    </Card>
  </>
}
