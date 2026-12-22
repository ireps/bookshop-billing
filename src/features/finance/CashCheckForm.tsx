import { useEffect, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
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
import { SalesService } from '../../services/transactions'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { money, type Rec, type TabProps } from './shared'

type CashInput = z.input<typeof cashCheckFormSchema>
type CashOutput = z.output<typeof cashCheckFormSchema>

const blankCashCheck = (): CashInput => ({ businessDate: todayLocal(), openingFloat: '', physicalCash: '', onlineReceived: '' })

const closingValues = (closing: Rec<'DailyClosing'>): CashInput => ({
  businessDate: closing.businessDate,
  openingFloat: (closing.openingFloatPaise / 100).toFixed(2),
  physicalCash: (closing.physicalClosingCashPaise / 100).toFixed(2),
  onlineReceived: closing.countedOnlinePaise !== undefined ? (closing.countedOnlinePaise / 100).toFixed(2) : '',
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
  const { register, handleSubmit, control, formState: { errors } } = useForm<CashInput, unknown, CashOutput>({
    resolver: zodResolver(cashCheckFormSchema), defaultValues: editing ? closingValues(editing) : blankCashCheck(),
  })
  // The day's bills with their cash and online amounts, so a bill paid the other way can be switched in one tap.
  const checkFairId = editing?.fairId ?? fairId
  const checkDate = useWatch({ control, name: 'businessDate' })
  const dayKey = checkFairId && /^\d{4}-\d{2}-\d{2}$/.test(checkDate ?? '') ? `${checkFairId}|${checkDate}` : ''
  const [loadedDay, setLoadedDay] = useState<{ key: string; version: number; data: Awaited<ReturnType<ReconciliationService['dayBills']>> }>()
  const [dayVersion, setDayVersion] = useState(0)
  const [switching, setSwitching] = useState('')
  useEffect(() => {
    if (!dayKey) return
    let cancelled = false
    const [loadFair, loadDate] = dayKey.split('|')
    void new ReconciliationService(repository).dayBills(loadFair, loadDate).then((data) => { if (!cancelled) setLoadedDay({ key: dayKey, version: dayVersion, data }) })
    return () => { cancelled = true }
  }, [dayKey, dayVersion])
  // Only the chosen fair and day's bills are shown, never an earlier day's still on screen.
  const day = loadedDay && loadedDay.key === dayKey ? loadedDay.data : undefined

  async function switchMode(billId: string, label: string, mode: 'cash' | 'online') {
    setError(''); setMessage('')
    setSwitching(billId)
    try {
      await new SalesService(repository).switchPaymentMode(billId, mode)
      setMessage(`Bill ${label} is now ${mode === 'cash' ? 'cash' : 'online'}.`)
      setDayVersion((current) => current + 1)
      // A saved cash check for this day was worked out again: show the new figures.
      if (result && result.fairId === checkFairId && result.businessDate === checkDate) {
        const updated = (await repository.getAll('DailyClosing')).find((item): item is Rec<'DailyClosing'> => item.type === 'DailyClosing' && item.id === result.id)
        if (updated) onResult(updated)
      }
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Payment not switched') }
    finally { setSwitching('') }
  }

  async function moveHere(billId: string, label: string) {
    setError(''); setMessage('')
    setSwitching(billId)
    try {
      const { changed, skipped } = await new SalesService(repository).changeBillDates([billId], checkDate, `Belongs to the ${checkDate} cash check`)
      if (!changed) throw new Error(skipped[0] ? `Bill ${label} not moved: ${skipped[0].why}` : `Bill ${label} not moved`)
      setMessage(`Bill ${label} moved to ${checkDate}.`)
      setDayVersion((current) => current + 1)
      if (result && result.fairId === checkFairId && result.businessDate === checkDate) {
        const updated = (await repository.getAll('DailyClosing')).find((item): item is Rec<'DailyClosing'> => item.type === 'DailyClosing' && item.id === result.id)
        if (updated) onResult(updated)
      }
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Bill not moved') }
    finally { setSwitching('') }
  }

  async function save(values: CashOutput) {
    setError(''); setMessage('')
    if (!editing && !fairId) return setError('Select a fair')
    try {
      const input = { fairId: editing?.fairId ?? fairId, businessDate: values.businessDate, openingFloatPaise: values.openingFloatPaise, countedOnlinePaise: values.countedOnlinePaise }
      const reconciliation = new ReconciliationService(repository)
      const closing = editing
        ? await reconciliation.updateClosing(editing.id, input, values.physicalClosingCashPaise, correctionReason)
        : await reconciliation.closeDay({ ...input, reason: '' }, values.physicalClosingCashPaise)
      onResult(closing)
      onEditingChange(null); setCorrectionReason('')
      const online = closing.onlineDifferencePaise ?? 0
      setMessage(closing.differencePaise === 0 && online === 0 ? (closing.countedOnlinePaise !== undefined ? 'Cash and online reconcile exactly.' : 'Cash reconciles exactly.') : 'There is a difference to review.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Daily close could not be saved') }
  }

  return <form noValidate aria-label="Daily cash check" onSubmit={(event) => { void handleSubmit(save)(event) }}>
    <Card>
      <CardHeader><CardTitle>{editing ? 'Edit daily cash check' : 'Daily cash check'}</CardTitle></CardHeader>
      <FormGrid>
        <Field label="Cash check date" error={errors.businessDate?.message}><input type="date" {...register('businessDate')} /></Field>
        <Field label="Opening float (₹)" error={errors.openingFloat?.message}><input type="number" min="0" step="0.01" {...register('openingFloat')} /></Field>
        <Field label="Physical closing cash (₹)" error={errors.physicalCash?.message}><input type="number" min="0" step="0.01" {...register('physicalCash')} /></Field>
        <Field label="Online received (PhonePe) (₹)" error={errors.onlineReceived?.message}><input type="number" min="0" step="0.01" inputMode="decimal" placeholder="Optional" {...register('onlineReceived')} /></Field>
        {editing && <Field label="Reason for correction"><input value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} /></Field>}
      </FormGrid>
      {day && <div className="grid gap-2">
        <p className="text-sm font-medium tabular-nums">Cash from bills {money(day.cashPaise)} · Online from bills {money(day.onlinePaise)}</p>
        {day.bills.length === 0 ? <p className="text-sm text-muted-foreground">No bills on this day.</p> : <Table aria-label="Bills on this day">
          <TableHeader><TableRow><TableHead>Bill</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Paid by</TableHead></TableRow></TableHeader>
          <TableBody>{day.bills.map((item) => <TableRow key={item.id}>
            <TableCell className="font-medium">{item.label}</TableCell>
            <TableCell className="text-right tabular-nums">{money(item.cashPaise + item.onlinePaise)}</TableCell>
            <TableCell>{item.mode === 'split' ? <span className="text-sm text-muted-foreground tabular-nums">Split · cash {money(item.cashPaise)} · online {money(item.onlinePaise)}</span>
              : item.mode === 'none' ? <span className="text-sm text-muted-foreground">No payment</span>
              : <div className="inline-flex gap-1 rounded-lg bg-muted p-1" role="group" aria-label={`Paid by for ${item.label}`}>
                {(['cash', 'online'] as const).map((mode) => <button key={mode} type="button" aria-pressed={item.mode === mode} disabled={switching === item.id}
                  aria-label={item.mode === mode ? `${item.label} paid by ${mode}` : `Switch ${item.label} to ${mode}`}
                  className={`h-11 cursor-pointer rounded-md px-4 text-sm font-medium ${item.mode === mode ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}
                  onClick={() => { if (item.mode !== mode) void switchMode(item.id, item.label, mode) }}>{mode === 'cash' ? 'Cash' : 'Online'}</button>)}
              </div>}</TableCell>
          </TableRow>)}</TableBody>
        </Table>}
        {day.otherDays.length > 0 && <div className="grid gap-1 rounded-lg border border-warning/40 bg-warning/10 p-3">
          <p className="text-sm font-medium">{day.otherDays.length === 1 ? '1 bill was' : `${day.otherDays.length} bills were`} saved or edited on this day but {day.otherDays.length === 1 ? 'is' : 'are'} dated another day, so {day.otherDays.length === 1 ? 'it is' : 'they are'} not in this check.</p>
          <p className="text-xs text-muted-foreground">If the money came in on this day, move the bill here.</p>
          <Table aria-label="Saved on this day for other dates">
            <TableHeader><TableRow><TableHead>Bill</TableHead><TableHead>Dated</TableHead><TableHead className="text-right">Amount</TableHead><TableHead><span className="sr-only">Move</span></TableHead></TableRow></TableHeader>
            <TableBody>{day.otherDays.map((item) => <TableRow key={item.id}>
              <TableCell className="font-medium">{item.label}</TableCell>
              <TableCell className="whitespace-nowrap">{item.businessDate}</TableCell>
              <TableCell className="text-right tabular-nums">{money(item.cashPaise + item.onlinePaise)}<span className="block text-xs text-muted-foreground">{item.cashPaise && item.onlinePaise ? 'Split' : item.onlinePaise ? 'Online' : 'Cash'}</span></TableCell>
              <TableCell className="text-right"><Button size="sm" variant="outline" className="h-11" disabled={switching === item.id} aria-label={`Move ${item.label} to ${checkDate}`} onClick={() => void moveHere(item.id, item.label)}>Move here</Button></TableCell>
            </TableRow>)}</TableBody>
          </Table>
        </div>}
      </div>}
      {result && <Alert variant={result.differencePaise === 0 && (result.onlineDifferencePaise ?? 0) === 0 ? 'success' : 'warning'} className="grid gap-1 tabular-nums">
        <span>Cash: expected {money(result.expectedClosingCashPaise)} · Difference {money(result.differencePaise)}</span>
        {result.countedOnlinePaise !== undefined && <span>Online: expected {money(result.expectedOnlinePaise ?? 0)} · Difference {money(result.onlineDifferencePaise ?? 0)}</span>}
      </Alert>}
      <CardFooter>
        {editing && <Button variant="outline" onClick={() => { onEditingChange(null); setCorrectionReason('') }}>Cancel edit</Button>}
        <Button type="submit" disabled={Boolean(editing) && !correctionReason.trim()}>{editing ? 'Save changes' : 'Calculate and close day'}</Button>
      </CardFooter>
    </Card>
  </form>
}
