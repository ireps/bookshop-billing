import BarChart from '../../components/BarChart'
import { Card, CardDescription, CardHeader, CardTitle } from '../../components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import type { FinanceRecords } from './useFinanceData'
import { money } from './shared'
import { Figure, ReportActions, Statement } from './reportParts'
import { shortDate } from './reportFiles'

export default function OverviewTab({ report, split, allFairs, scope, onMessage }: {
  report: FinanceRecords['report']; split: FinanceRecords['profitSplit']; allFairs: boolean; scope: string; onMessage: (text: string) => void
}) {
  const s = report.sales
  const count = split.memberCount
  // Shown only when a member paid an expense from their own money.
  const paidBack = split.members.some((member) => member.expensesPaidPaise !== 0)
  const sum = (pick: (member: FinanceRecords['profitSplit']['members'][number]) => number) => split.members.reduce((total, member) => total + pick(member), 0)
  return <div className="grid gap-6 printable">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold">Overview · {scope}</h2>
        <p className="text-sm text-muted-foreground">{s.billCount} {s.billCount === 1 ? 'bill' : 'bills'} · {s.copies} {s.copies === 1 ? 'copy' : 'copies'} sold{s.voidCount ? ` · ${s.voidCount} void` : ''}</p>
      </div>
      <ReportActions name="overview" onMessage={onMessage} />
    </div>
    <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Money summary">
      <Figure label="Net sales" paise={s.netSalePaise} accent="border-t-orange-500" note="After discounts and returns" />
      <Figure label="Collected" paise={s.collectedPaise} accent="border-t-sky-500" note="Net sales less paid short" />
      <Figure label="OnlyCartoons share" paise={s.storeSharePaise} accent="border-t-teal-500" note="Net sales less partner earnings" />
      <Figure label="Operating result" paise={s.resultPaise} accent={s.resultPaise < 0 ? 'border-t-rose-500' : 'border-t-emerald-500'} tone={s.resultPaise < 0 ? 'bad' : 'good'} note="Share less expenses and paid short" />
    </section>
    <div className="grid gap-4 lg:grid-cols-2">
      <Statement title="Sales: from MRP to money collected" label="Sales steps" steps={[
        { label: 'Books at MRP', paise: s.grossMrpPaise },
        { label: 'Discounts', paise: s.discountPaise, sign: '−' },
        { label: 'Billed', paise: s.billedPaise, sign: '=' },
        { label: 'Returns refunded', paise: s.refundsPaise, sign: '−' },
        { label: 'Net sales', paise: s.netSalePaise, sign: '=' },
        { label: 'Paid short (store loss)', paise: s.shortPaidPaise, sign: '−' },
        ...(s.overPaidPaise > 0 ? [{ label: 'Paid extra (store gain)', paise: s.overPaidPaise, sign: '+' as const }] : []),
        { label: 'Collected', paise: s.collectedPaise, sign: '=' },
      ]} />
      <Statement title="Shares: who gets what" label="Share steps" steps={[
        { label: 'Net sales', paise: s.netSalePaise },
        { label: 'Partner earnings', paise: s.partnerEarningsPaise, sign: '−', note: 'Owed to creators and publishers' },
        { label: 'OnlyCartoons share', paise: s.storeSharePaise, sign: '=' },
        { label: 'Business expenses', paise: s.expensesPaise, sign: '−' },
        { label: 'Paid short (store loss)', paise: s.shortPaidPaise, sign: '−' },
        ...(s.overPaidPaise > 0 ? [{ label: 'Paid extra (store gain)', paise: s.overPaidPaise, sign: '+' as const }] : []),
        { label: 'Operating result', paise: s.resultPaise, sign: '=' },
      ]} />
    </div>
    {report.days.length > 0 && <Card>
      <CardHeader><CardTitle>Net sales by day</CardTitle><CardDescription>Sales less that day's refunds. Day-by-day figures are under Collections.</CardDescription></CardHeader>
      <BarChart label="Net sales by day" format={money} bars={report.days.map((day) => ({ key: day.date, label: shortDate(day.date), value: day.salesPaise - day.refundsPaise }))} />
    </Card>}
    <Card>
      <CardHeader>
        <CardTitle>Profit split</CardTitle>
        <CardDescription>
          {count === 0
            ? 'Mark the OnlyCartoons members in Partners (open a partner, then tick “OnlyCartoons member”). Their profit split shows here.'
            : `Each member keeps the earnings from their own books. The operating result${allFairs ? ' of all fairs' : ' of this fair'} (${money(split.sharedProfitPaise)}) is split equally between ${count} ${count === 1 ? 'member' : 'members'}.${paidBack ? ' Expenses a member paid from their own money are paid back to them.' : ''}`}
        </CardDescription>
      </CardHeader>
      {split.members.length > 0 && <Table aria-label="Profit split">
        <TableHeader><TableRow>
          <TableHead>Member</TableHead><TableHead className="text-right">Own book sales</TableHead>
          <TableHead className="text-right">Share of profit</TableHead>{paidBack && <TableHead className="text-right">Expenses paid back</TableHead>}<TableHead className="text-right">Total</TableHead>
        </TableRow></TableHeader>
        <TableBody>{split.members.map((member) => <TableRow key={member.partnerId}>
          <TableCell className="font-medium">{member.name}</TableCell>
          <TableCell className="text-right tabular-nums">{money(member.ownSalesPaise)}</TableCell>
          <TableCell className={`text-right tabular-nums ${member.profitSharePaise < 0 ? 'text-rose-700' : ''}`}>{money(member.profitSharePaise)}</TableCell>
          {paidBack && <TableCell className="text-right tabular-nums">{money(member.expensesPaidPaise)}</TableCell>}
          <TableCell className="text-right font-semibold tabular-nums">{money(member.totalPaise)}</TableCell>
        </TableRow>)}</TableBody>
        <TableFooter><TableRow>
          <TableCell>Total</TableCell>
          <TableCell className="text-right tabular-nums">{money(sum((member) => member.ownSalesPaise))}</TableCell>
          <TableCell className="text-right tabular-nums">{money(sum((member) => member.profitSharePaise))}</TableCell>
          {paidBack && <TableCell className="text-right tabular-nums">{money(sum((member) => member.expensesPaidPaise))}</TableCell>}
          <TableCell className="text-right tabular-nums">{money(sum((member) => member.totalPaise))}</TableCell>
        </TableRow></TableFooter>
      </Table>}
    </Card>
  </div>
}
