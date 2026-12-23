import { Card, CardDescription, CardHeader, CardTitle } from '../../components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { collectionsCsv, type CollectionDay } from '../../services/financeReports'
import { cn } from '../../lib/utils'
import type { FinanceRecords } from './useFinanceData'
import { money } from './shared'
import { Figure, ReportActions, Statement } from './reportParts'
import { shortDate } from './reportFiles'

const difference = (paise: number | undefined) => paise === undefined ? '–' : paise === 0 ? 'Matches' : `${paise > 0 ? '+' : '−'}${money(Math.abs(paise))}`
/** A day's amount with its running total underneath, so the table doesn't get wider. */
function WithSoFar({ paise, soFar }: { paise: number; soFar: number }) {
  return <><span className="block">{money(paise)}</span><span className="block text-xs text-muted-foreground">{money(soFar)} so far</span></>
}
const sumOf = (days: CollectionDay[], pick: (day: CollectionDay) => number) => days.reduce((total, day) => total + pick(day), 0)

export default function CollectionsTab({ report, scope, onMessage }: { report: FinanceRecords['report']; scope: string; onMessage: (text: string) => void }) {
  const c = report.collections
  const days = report.days
  // Columns that are empty for every day are left out, so the table fits the iPad.
  const anyRefunds = days.some((day) => day.refundsPaise), anyShort = days.some((day) => day.shortPaise), anyExtra = days.some((day) => day.extraPaise)
  const anyPartners = days.some((day) => day.partnersInPaise || day.partnersOutPaise)
  // Cash and online results on their own lines, so the column stays narrow.
  const checkText = (day: CollectionDay) => {
    if (!day.cashCheck) return 'Not checked'
    return <>
      <span className="block">Cash {difference(day.cashCheck.cashDifferencePaise).toLowerCase()}</span>
      {day.cashCheck.countedOnlinePaise !== undefined && <span className="block">Online {difference(day.cashCheck.onlineDifferencePaise).toLowerCase()}</span>}
    </>
  }
  return <div className="grid gap-6 printable">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold">Collections · {scope}</h2>
        <p className="text-sm text-muted-foreground">Money in and out by cash and online (PhonePe), and how the daily cash checks came out.</p>
      </div>
      <ReportActions name="collections" csv={() => collectionsCsv(days)} onMessage={onMessage} />
    </div>
    <section className="grid gap-4 sm:grid-cols-3" aria-label="Collections summary">
      <Figure label="Cash from bills" paise={c.cashPaise} accent="border-t-amber-500" />
      <Figure label="Online from bills" paise={c.onlinePaise} accent="border-t-sky-500" />
      <Figure label="Cash check differences" paise={c.cashDifferencePaise} accent={c.cashDifferencePaise < 0 ? 'border-t-rose-500' : 'border-t-emerald-500'}
        tone={c.cashDifferencePaise < 0 ? 'bad' : undefined}
        note={c.checkedDays ? `${c.checkedDays} ${c.checkedDays === 1 ? 'day' : 'days'} checked${c.onlineDifferencePaise ? ` · online ${difference(c.onlineDifferencePaise)}` : ''}` : 'No daily cash check yet'} />
    </section>
    <div className="grid gap-4 lg:grid-cols-2">
      <Statement title="Cash" label="Cash steps" steps={[
        { label: 'From bills', paise: c.cashPaise },
        { label: 'Received from partners', paise: c.partnersInCashPaise, sign: '+' },
        { label: 'Refunds', paise: c.refundsCashPaise, sign: '−' },
        { label: 'Expenses and charges', paise: c.expensesCashPaise, sign: '−' },
        { label: 'Paid to partners', paise: c.partnersOutCashPaise, sign: '−' },
        { label: 'Cash kept', paise: c.netCashPaise, sign: '=' },
      ]} />
      <Statement title="Online (PhonePe)" label="Online steps" steps={[
        { label: 'From bills', paise: c.onlinePaise },
        { label: 'Received from partners', paise: c.partnersInOnlinePaise, sign: '+' },
        { label: 'Refunds', paise: c.refundsOnlinePaise, sign: '−' },
        { label: 'Expenses and charges', paise: c.expensesOnlinePaise, sign: '−' },
        { label: 'Paid to partners', paise: c.partnersOutOnlinePaise, sign: '−' },
        { label: 'Online kept', paise: c.netOnlinePaise, sign: '=' },
      ]} />
    </div>
    <Card>
      <CardHeader><CardTitle>Day by day</CardTitle><CardDescription>Under each amount: the running total so far (net sales take off refunds). Expenses include charges to partners. A difference is counted less expected.</CardDescription></CardHeader>
      {days.length === 0 ? <p className="text-sm text-muted-foreground">No sales or payments yet.</p> : <div className="overflow-x-auto"><Table aria-label="Collections by day">
        <TableHeader><TableRow>
          <TableHead>Day</TableHead><TableHead className="text-right">Bills</TableHead><TableHead className="text-right">Sales</TableHead>
          <TableHead className="text-right">Cash</TableHead><TableHead className="text-right">Online</TableHead>{anyRefunds && <TableHead className="text-right">Refunds</TableHead>}
          {anyShort && <TableHead className="text-right">Short</TableHead>}{anyExtra && <TableHead className="text-right">Extra</TableHead>}<TableHead className="text-right">Expenses</TableHead>{anyPartners && <TableHead className="text-right">Partners in / out</TableHead>}
          <TableHead>Cash check</TableHead>
        </TableRow></TableHeader>
        <TableBody>{days.map((day) => <TableRow key={day.date}>
          <TableCell className="font-medium whitespace-nowrap">{shortDate(day.date)}</TableCell>
          <TableCell className="text-right tabular-nums">{day.billCount}</TableCell>
          <TableCell className="text-right tabular-nums whitespace-nowrap"><WithSoFar paise={day.salesPaise} soFar={day.salesToDatePaise} /></TableCell>
          <TableCell className="text-right tabular-nums whitespace-nowrap"><WithSoFar paise={day.cashPaise} soFar={day.cashToDatePaise} /></TableCell>
          <TableCell className="text-right tabular-nums whitespace-nowrap"><WithSoFar paise={day.onlinePaise} soFar={day.onlineToDatePaise} /></TableCell>
          {anyRefunds && <TableCell className="text-right tabular-nums">{day.refundsPaise ? money(day.refundsPaise) : '–'}</TableCell>}
          {anyShort && <TableCell className="text-right tabular-nums">{day.shortPaise ? money(day.shortPaise) : '–'}</TableCell>}{anyExtra && <TableCell className="text-right tabular-nums">{day.extraPaise ? money(day.extraPaise) : '–'}</TableCell>}
          <TableCell className="text-right tabular-nums">{day.expensesPaise ? money(day.expensesPaise) : '–'}</TableCell>
          {anyPartners && <TableCell className="text-right tabular-nums whitespace-nowrap">{day.partnersInPaise || day.partnersOutPaise ? `${money(day.partnersInPaise)} / ${money(day.partnersOutPaise)}` : '–'}</TableCell>}
          <TableCell className={cn('tabular-nums whitespace-nowrap', !day.cashCheck && 'text-muted-foreground', ((day.cashCheck?.cashDifferencePaise ?? 0) < 0 || (day.cashCheck?.onlineDifferencePaise ?? 0) < 0) && 'text-rose-700')}>{checkText(day)}</TableCell>
        </TableRow>)}</TableBody>
        <TableFooter><TableRow>
          <TableCell>Total</TableCell>
          <TableCell className="text-right tabular-nums">{sumOf(days, (day) => day.billCount)}</TableCell>
          <TableCell className="text-right tabular-nums">{money(sumOf(days, (day) => day.salesPaise))}</TableCell>
          <TableCell className="text-right tabular-nums">{money(c.cashPaise)}</TableCell>
          <TableCell className="text-right tabular-nums">{money(c.onlinePaise)}</TableCell>
          {anyRefunds && <TableCell className="text-right tabular-nums">{money(c.refundsCashPaise + c.refundsOnlinePaise)}</TableCell>}
          {anyShort && <TableCell className="text-right tabular-nums">{money(sumOf(days, (day) => day.shortPaise))}</TableCell>}{anyExtra && <TableCell className="text-right tabular-nums">{money(sumOf(days, (day) => day.extraPaise))}</TableCell>}
          <TableCell className="text-right tabular-nums">{money(c.expensesCashPaise + c.expensesOnlinePaise)}</TableCell>
          {anyPartners && <TableCell className="text-right tabular-nums whitespace-nowrap">{money(c.partnersInCashPaise + c.partnersInOnlinePaise)} / {money(c.partnersOutCashPaise + c.partnersOutOnlinePaise)}</TableCell>}
          <TableCell className="tabular-nums whitespace-nowrap">{c.checkedDays ? `Cash ${difference(c.cashDifferencePaise).toLowerCase()}` : ''}</TableCell>
        </TableRow></TableFooter>
      </Table></div>}
    </Card>
  </div>
}
