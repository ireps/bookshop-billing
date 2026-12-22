import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import DeleteButton from '../../components/DeleteButton'
import Field from '../../components/Field'
import RowMenu from '../../components/RowMenu'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from '../../components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { todayLocal } from '../../domain/dates'
import { rupeesToPaise } from '../../forms/schemas'
import { repository } from '../../db/localRepository'
import { ReconciliationService } from '../../services/finance'
import { SalesService } from '../../services/transactions'
import { cn } from '../../lib/utils'
import type { FinanceData } from './useFinanceData'
import { auditsFor, money, type Rec, type TabProps } from './shared'

type Day = Awaited<ReturnType<ReconciliationService['dayBills']>>

interface Props extends TabProps {
  data: Pick<FinanceData, 'dailyClosings' | 'auditLogs' | 'fairNames'>
  /** Opening a past check of another fair switches the Active fair to it. */
  setFairId: (fairId: string) => void
}

const rupees = (paise: number | undefined) => paise === undefined ? '' : (paise / 100).toFixed(2)
const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value)
function shiftDay(date: string, days: number) {
  const [year, month, day] = date.split('-').map(Number)
  return todayLocal(new Date(year, month - 1, day + days))
}
/** "₹18.00 short", "₹5.00 over" or "Matches". */
function differenceText(paise: number, matches = 'Matches') {
  return paise === 0 ? matches : `${money(Math.abs(paise))} ${paise < 0 ? 'short' : 'over'}`
}
const differenceTone = (paise: number) => paise === 0 ? 'success' : 'warning'

/**
 * One fair's day at a time: how the expected cash is made up, the cash and PhonePe counted with the difference as
 * you type, and the day's bills in bill-book order with a cash/online switch. A day already checked opens with its
 * figures, to update with a reason. Past checks are listed below, newest first; tapping one opens that day.
 */
export default function CashCheckTab({ data, fairId, setFairId, refresh, setMessage, setError }: Props) {
  const { dailyClosings, auditLogs, fairNames } = data
  const [date, setDate] = useState(todayLocal())
  const [float, setFloat] = useState('')
  const [counted, setCounted] = useState('')
  const [online, setOnline] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState('')
  const [version, setVersion] = useState(0)
  const dayKey = fairId && isDate(date) ? `${fairId}|${date}` : ''
  const [loaded, setLoaded] = useState<{ key: string; version: number; day: Day }>()

  useEffect(() => {
    if (!dayKey) return
    let cancelled = false
    const [loadFair, loadDate] = dayKey.split('|')
    void new ReconciliationService(repository).dayBills(loadFair, loadDate).then((day) => { if (!cancelled) setLoaded({ key: dayKey, version, day }) })
    return () => { cancelled = true }
  }, [dayKey, version])
  const day = loaded && loaded.key === dayKey ? loaded.day : undefined
  const saved = day?.closing

  // A new day fills the boxes from its saved check, or empties them. Reloads of the same day keep what was typed.
  const [filledFor, setFilledFor] = useState('')
  if (day && loaded && filledFor !== loaded.key) {
    setFilledFor(loaded.key)
    setFloat(saved ? rupees(saved.openingFloatPaise) : '')
    setCounted(saved ? rupees(saved.physicalClosingCashPaise) : '')
    setOnline(saved ? rupees(saved.countedOnlinePaise) : '')
    setReason('')
  }

  const floatPaise = float.trim() === '' ? 0 : rupeesToPaise(float)
  const countedPaise = counted.trim() === '' ? undefined : rupeesToPaise(counted)
  const onlinePaise = online.trim() === '' ? undefined : rupeesToPaise(online)
  const parts = day?.breakdown
  const expectedCash = parts && floatPaise !== undefined ? floatPaise + parts.expectedClosingCashPaise : undefined
  const expectedOnline = parts?.expectedOnlinePaise
  const cashDifference = expectedCash !== undefined && countedPaise !== undefined ? countedPaise - expectedCash : undefined
  const onlineDifference = expectedOnline !== undefined && onlinePaise !== undefined ? onlinePaise - expectedOnline : undefined
  const changed = saved && (floatPaise !== saved.openingFloatPaise || countedPaise !== saved.physicalClosingCashPaise || onlinePaise !== saved.countedOnlinePaise)
  // Bills, expenses or payments recorded after the check was saved change what was expected.
  const stale = Boolean(saved) && expectedCash !== undefined && (expectedCash !== saved!.expectedClosingCashPaise || (saved!.expectedOnlinePaise !== undefined && expectedOnline !== saved!.expectedOnlinePaise))
  const bad = 'Enter an amount in rupees (0 or more)'
  const badFloat = float.trim() !== '' && floatPaise === undefined ? bad : undefined
  const badCounted = counted.trim() !== '' && countedPaise === undefined ? bad : undefined
  const badOnline = online.trim() !== '' && onlinePaise === undefined ? bad : undefined
  const valid = floatPaise !== undefined && countedPaise !== undefined && (online.trim() === '' || onlinePaise !== undefined)

  async function after(text: string) {
    setMessage(text)
    setVersion((current) => current + 1)
    await refresh()
  }

  async function save() {
    if (!fairId || !valid || countedPaise === undefined || floatPaise === undefined) return
    setError(''); setMessage(''); setBusy('save')
    try {
      const input = { fairId, businessDate: date, openingFloatPaise: floatPaise, countedOnlinePaise: onlinePaise }
      const service = new ReconciliationService(repository)
      const closing = saved
        ? await service.updateClosing(saved.id, input, countedPaise, reason)
        : await service.closeDay({ ...input, reason: '' }, countedPaise)
      const outcome = [closing.differencePaise === 0 ? 'Cash matches' : `Cash ${differenceText(closing.differencePaise)}`]
      if (closing.onlineDifferencePaise !== undefined) outcome.push(closing.onlineDifferencePaise === 0 ? 'online matches' : `online ${differenceText(closing.onlineDifferencePaise)}`)
      // The boxes already hold what was saved, so they are not filled again.
      setReason('')
      await after(`Cash check ${saved ? 'updated' : 'saved'} for ${date}. ${outcome.join(', ')}.`)
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Cash check not saved') }
    finally { setBusy('') }
  }

  async function switchMode(billId: string, label: string, mode: 'cash' | 'online') {
    setError(''); setMessage(''); setBusy(billId)
    try {
      await new SalesService(repository).switchPaymentMode(billId, mode)
      await after(`Bill ${label} is now ${mode}.`)
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Payment not switched') }
    finally { setBusy('') }
  }

  async function moveHere(billId: string, label: string) {
    setError(''); setMessage(''); setBusy(billId)
    try {
      const { changed: moved, skipped } = await new SalesService(repository).changeBillDates([billId], date, `Belongs to the ${date} cash check`)
      if (!moved) throw new Error(skipped[0] ? `Bill ${label} not moved: ${skipped[0].why}` : `Bill ${label} not moved`)
      await after(`Bill ${label} moved to ${date}.`)
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Bill not moved') }
    finally { setBusy('') }
  }

  function openPast(closing: Rec<'DailyClosing'>) {
    if (closing.fairId !== fairId) setFairId(closing.fairId)
    setDate(closing.businessDate)
    window.scrollTo?.({ top: 0, behavior: 'smooth' })
  }

  const past = dailyClosings.filter((closing) => !fairId || closing.fairId === fairId)
    .sort((left, right) => right.businessDate.localeCompare(left.businessDate) || (fairNames.get(left.fairId) ?? '').localeCompare(fairNames.get(right.fairId) ?? ''))
  const line = (label: string, paise: number, sign: '+' | '−' | '' = '') => <TableRow key={label}>
    <TableCell>{sign && <span aria-hidden className="mr-1 inline-block w-3 text-muted-foreground">{sign}</span>}{label}</TableCell>
    <TableCell className="text-right tabular-nums">{money(paise)}</TableCell>
  </TableRow>
  const result = (difference: number | undefined, label: string) => difference === undefined ? null
    : <p className={cn('text-sm font-semibold tabular-nums', difference === 0 ? 'text-success' : 'text-warning')}>{differenceText(difference, `${label} matches`)}</p>

  return <>
    <form noValidate aria-label="Daily cash check" onSubmit={(event) => { event.preventDefault(); void save() }}>
      <Card>
        <CardHeader>
          <CardTitle>Daily cash check</CardTitle>
          <CardDescription>Pick the day, count the cash drawer and check the PhonePe total. The difference shows as you type.</CardDescription>
        </CardHeader>
        <div className="flex flex-wrap items-end gap-2">
          <Button type="button" variant="outline" size="icon" className="size-11" aria-label="Previous day" onClick={() => isDate(date) && setDate(shiftDay(date, -1))}><ChevronLeft aria-hidden /></Button>
          <Field label="Cash check date" className="w-44"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field>
          <Button type="button" variant="outline" size="icon" className="size-11" aria-label="Next day" onClick={() => isDate(date) && setDate(shiftDay(date, 1))}><ChevronRight aria-hidden /></Button>
          {day && <Badge variant={saved ? 'success' : 'secondary'} className="mb-3">{saved ? 'Checked' : 'Not checked yet'}</Badge>}
        </div>
        {!fairId && <p className="text-sm text-muted-foreground">Choose the fair under Active fair to do its cash check.</p>}

        {fairId && parts && <div className="grid gap-6 lg:grid-cols-2">
          <section className="grid content-start gap-3" aria-label="What should be there">
            <Field label="Opening float (₹)" error={badFloat} hint="Cash in the drawer when the day started."><input type="number" min="0" step="0.01" inputMode="decimal" placeholder="0.00" value={float} onChange={(event) => setFloat(event.target.value)} /></Field>
            <Table aria-label="Expected cash">
              <TableBody>
                {line('Opening float', floatPaise ?? 0)}
                {line(`Cash from bills (${day.bills.filter((bill) => bill.cashPaise > 0).length})`, parts.cashSalesPaise, '+')}
                {parts.partnersInCashPaise > 0 && line('Cash from partners', parts.partnersInCashPaise, '+')}
                {parts.cashRefundsPaise > 0 && line('Cash refunds', parts.cashRefundsPaise, '−')}
                {parts.cashExpensesPaise > 0 && line('Cash spent on expenses', parts.cashExpensesPaise, '−')}
                {parts.partnersOutCashPaise > 0 && line('Cash paid to partners', parts.partnersOutCashPaise, '−')}
              </TableBody>
              <TableFooter><TableRow><TableCell className="font-semibold">Expected in the drawer</TableCell><TableCell className="text-right font-semibold tabular-nums">{expectedCash === undefined ? '—' : money(expectedCash)}</TableCell></TableRow></TableFooter>
            </Table>
          </section>
          <section className="grid content-start gap-4" aria-label="What was counted">
            <div className="grid gap-1">
              <Field label="Cash counted in the drawer (₹)" error={badCounted}><input type="number" min="0" step="0.01" inputMode="decimal" value={counted} onChange={(event) => setCounted(event.target.value)} /></Field>
              {result(cashDifference, 'Cash')}
            </div>
            <div className="grid gap-1">
              <Field label="Online received (PhonePe) (₹)" error={badOnline} hint={`Expected online ${money(expectedOnline ?? 0)}: ${money(parts.onlineSalesPaise)} from bills${parts.partnersInOnlinePaise ? ` + ${money(parts.partnersInOnlinePaise)} from partners` : ''}. Optional.`}>
                <input type="number" min="0" step="0.01" inputMode="decimal" placeholder="Optional" value={online} onChange={(event) => setOnline(event.target.value)} />
              </Field>
              {result(onlineDifference, 'Online')}
            </div>
            {stale && <p className="rounded-md bg-warning/10 p-2 text-sm text-warning">Records changed since this check was saved (it expected {money(saved!.expectedClosingCashPaise)} cash). Update it to save the new figures.</p>}
            {saved && <Field label="Reason for the change" hint="This day was already checked; changes are kept in its history."><input value={reason} onChange={(event) => setReason(event.target.value)} /></Field>}
          </section>
        </div>}

        {fairId && day && <CardFooter>
          <Button type="submit" className="h-12 px-6" disabled={busy === 'save' || !valid || (Boolean(saved) && ((!changed && !stale) || !reason.trim()))}>{saved ? 'Update cash check' : 'Save cash check'}</Button>
        </CardFooter>}

        {fairId && day && <section className="grid gap-2" aria-label="The day’s bills">
          <h3 className="text-sm font-semibold">Bills on this day <span className="font-normal text-muted-foreground tabular-nums">· cash {money(day.cashPaise)} · online {money(day.onlinePaise)}</span></h3>
          <p className="text-xs text-muted-foreground">If the drawer or PhonePe doesn’t match, find the bill by its amount and tap the other way it was paid.</p>
          {day.bills.length === 0 ? <p className="text-sm text-muted-foreground">No bills on this day.</p> : <Table aria-label="Bills on this day">
            <TableHeader><TableRow><TableHead>Bill</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Paid by</TableHead></TableRow></TableHeader>
            <TableBody>{day.bills.map((item) => <TableRow key={item.id}>
              <TableCell className="font-medium">{item.label}</TableCell>
              <TableCell className="text-right tabular-nums">{money(item.cashPaise + item.onlinePaise)}</TableCell>
              <TableCell>{item.mode === 'split' ? <span className="text-sm text-muted-foreground tabular-nums">Split · cash {money(item.cashPaise)} · online {money(item.onlinePaise)}</span>
                : item.mode === 'none' ? <span className="text-sm text-muted-foreground">No payment</span>
                : <div className="inline-flex gap-1 rounded-lg bg-muted p-1" role="group" aria-label={`Paid by for ${item.label}`}>
                  {(['cash', 'online'] as const).map((mode) => <button key={mode} type="button" aria-pressed={item.mode === mode} disabled={busy === item.id}
                    aria-label={item.mode === mode ? `${item.label} paid by ${mode}` : `Switch ${item.label} to ${mode}`}
                    className={cn('h-11 cursor-pointer rounded-md px-4 text-sm font-medium', item.mode === mode ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground')}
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
                <TableCell className="text-right"><Button type="button" size="sm" variant="outline" className="h-11" disabled={busy === item.id} aria-label={`Move ${item.label} to ${date}`} onClick={() => void moveHere(item.id, item.label)}>Move here</Button></TableCell>
              </TableRow>)}</TableBody>
            </Table>
          </div>}
        </section>}
      </Card>
    </form>

    <Card>
      <CardHeader><CardTitle>Past cash checks</CardTitle><CardDescription>Newest first. Tap a day to open it above.</CardDescription></CardHeader>
      {past.length === 0 ? <p className="text-sm text-muted-foreground">No cash checks yet.</p> : <Table aria-label="Past cash checks">
        <TableHeader><TableRow><TableHead>Day</TableHead><TableHead className="text-right">Cash expected</TableHead><TableHead className="text-right">Counted</TableHead><TableHead>Cash</TableHead><TableHead>Online</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
        <TableBody>{past.map((closing) => {
          const edits = auditsFor(auditLogs, 'DailyClosing', closing.id, ['daily-closing-edited'])
          const name = `cash check of ${closing.businessDate}`
          const open = closing.fairId === fairId && closing.businessDate === date
          return <TableRow key={closing.id} aria-current={open ? 'true' : undefined} className={cn(open && 'bg-accent')}>
            <TableCell>
              <button type="button" className="grid min-h-11 cursor-pointer text-left" aria-label={`Open the ${name}`} onClick={() => openPast(closing)}>
                <span className="font-medium underline-offset-4 hover:underline">{closing.businessDate}</span>
                {!fairId && <span className="text-xs text-muted-foreground">{fairNames.get(closing.fairId) ?? 'Unknown fair'}</span>}
                {edits.length > 0 && <span className="text-xs text-muted-foreground">Edited · {edits[0].reason}</span>}
              </button>
            </TableCell>
            <TableCell className="text-right tabular-nums">{money(closing.expectedClosingCashPaise)}</TableCell>
            <TableCell className="text-right tabular-nums">{money(closing.physicalClosingCashPaise)}</TableCell>
            <TableCell><Badge variant={differenceTone(closing.differencePaise)}>{differenceText(closing.differencePaise)}</Badge></TableCell>
            <TableCell>{closing.onlineDifferencePaise === undefined ? <span className="text-xs text-muted-foreground">Not counted</span> : <Badge variant={differenceTone(closing.onlineDifferencePaise)}>{differenceText(closing.onlineDifferencePaise)}</Badge>}</TableCell>
            <TableCell className="text-right">
              <RowMenu label={name}>
                <DeleteButton as="menu" type="DailyClosing" id={closing.id} name={name} onError={setError} onDone={(done) => { if (closing.id === saved?.id) { setFloat(''); setCounted(''); setOnline(''); setReason('') } void after(done) }} />
              </RowMenu>
            </TableCell>
          </TableRow>
        })}</TableBody>
      </Table>}
    </Card>
  </>
}
