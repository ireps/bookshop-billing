import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import AlphabetFilter from '../../components/AlphabetFilter'
import DeleteButton from '../../components/DeleteButton'
import Field from '../../components/Field'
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
}

export default function SettlementsTab({ data, fairId, setFairId, refresh, setMessage, setError }: Props) {
  const { settlements, partners, dailyClosings, auditLogs, fairNames, partnerNames } = data
  const [editing, setEditing] = useState<Rec<'PartnerSettlement'> | null>(null)
  const [correctionReason, setCorrectionReason] = useState('')
  const [editingClosing, setEditingClosing] = useState<Rec<'DailyClosing'> | null>(null)
  const [closingResult, setClosingResult] = useState<Rec<'DailyClosing'> | null>(null)
  const [letter, setLetter] = useState('')
  const [closingLetter, setClosingLetter] = useState('')
  const { register, handleSubmit, reset, getValues, formState: { errors } } = useForm<SettlementInput, unknown, SettlementOutput>({
    resolver: zodResolver(settlementFormSchema), defaultValues: blankSettlement(),
  })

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
  const shownSettlements = settlements.filter((settlement) => !fairId || settlement.fairId === fairId)
  const shownClosings = dailyClosings.filter((closing) => !fairId || closing.fairId === fairId)
  const closingName = (closing: Rec<'DailyClosing'>) => fairNames.get(closing.fairId) ?? ''
  return <>
    <form className="panel form-grid" noValidate onSubmit={(event) => { void handleSubmit(save)(event) }}><h2>{editing ? 'Edit settlement' : 'Record settlement'}</h2>
      <Field label="Partner" error={errors.partnerId?.message}><select {...register('partnerId')}><option value="">Select partner</option>{sortByName(partners, (partner) => partner.name).map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></Field>
      <Field label="Direction" error={errors.direction?.message}><select {...register('direction')}><option value="paid-to-partner">Paid to partner</option><option value="received-from-partner">Received from partner</option></select></Field>
      <Field label="Amount in rupees" error={errors.amount?.message}><input type="number" min="0.01" step="0.01" {...register('amount')} /></Field>
      <Field label="Payment method" error={errors.paymentMode?.message}><select {...register('paymentMode')}><option value="cash">Cash</option><option value="online">Online</option></select></Field>
      <Field label="Reference" error={errors.reference?.message}><input {...register('reference')} /></Field>
      <Field label="Settlement date" error={errors.businessDate?.message}><input type="date" {...register('businessDate')} /></Field>
      {editing && <label>Reason for correction<input value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} /></label>}
      <button className="primary" type="submit" disabled={Boolean(editing) && !correctionReason.trim()}>{editing ? 'Save changes' : 'Record settlement'}</button>
      {editing && <button className="secondary" type="button" onClick={cancelEdit}>Cancel edit</button>}
    </form>
    <section className="list-panel"><h2>Settlement ledger</h2><AlphabetFilter label="Partner first letter" value={letter} onChange={setLetter} />
      {sortByName(shownSettlements, (settlement) => partnerName(settlement.partnerId)).filter((settlement) => matchesAlphabetFilter(partnerName(settlement.partnerId), letter)).map((settlement) => {
        const edits = auditsFor(auditLogs, 'PartnerSettlement', settlement.id, ['settlement-edited'])
        return <div className="list-row" key={settlement.id}><span><strong>{partnerNames.get(settlement.partnerId) ?? 'Unknown partner'}</strong><small>{settlement.businessDate} · {settlement.direction} · {money(settlement.amountPaise)} · {settlement.paymentMode}</small>{edits.map((audit) => <small key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</small>)}</span><button className="secondary" onClick={() => startEdit(settlement)}>Edit</button><DeleteButton type="PartnerSettlement" id={settlement.id} name={`settlement with ${partnerNames.get(settlement.partnerId) ?? 'partner'} on ${settlement.businessDate}`} onError={setError} onDone={(done) => { if (editing?.id === settlement.id) cancelEdit(); setMessage(done); void refresh() }} /></div>
      })}
      {!shownSettlements.some((settlement) => matchesAlphabetFilter(partnerName(settlement.partnerId), letter)) && <p>No settlements match this filter.</p>}
    </section>
    <CashCheckForm key={editingClosing?.id ?? 'new'} editing={editingClosing} onEditingChange={setEditingClosing}
      result={closingResult} onResult={setClosingResult}
      fairId={fairId} refresh={refresh} setMessage={setMessage} setError={setError} />
    <section className="list-panel"><h2>Daily closing records</h2><AlphabetFilter label="Fair first letter" value={closingLetter} onChange={setClosingLetter} />
      {sortByName(shownClosings, (closing) => `${closingName(closing)} ${closing.businessDate}`).map((closing) => {
        const edits = auditsFor(auditLogs, 'DailyClosing', closing.id, ['daily-closing-edited'])
        return <div className="list-row" key={closing.id}><span><strong>{fairNames.get(closing.fairId) ?? 'Unknown fair'} · {closing.businessDate}</strong><small>Expected {money(closing.expectedClosingCashPaise)} · Physical {money(closing.physicalClosingCashPaise)} · Difference {money(closing.differencePaise)}</small>{edits.map((audit) => <small key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</small>)}</span><button className="secondary" onClick={() => startClosingEdit(closing)}>Edit</button><DeleteButton type="DailyClosing" id={closing.id} name={`cash check of ${closing.businessDate}`} onError={setError} onDone={(done) => { if (editingClosing?.id === closing.id) setEditingClosing(null); if (closingResult?.id === closing.id) setClosingResult(null); setMessage(done); void refresh() }} /></div>
      })}
      {!shownClosings.some((closing) => matchesAlphabetFilter(closingName(closing), closingLetter)) && <p>No daily closings match this filter.</p>}
    </section>
  </>
}
