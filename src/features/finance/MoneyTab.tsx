import { Card, CardDescription, CardHeader, CardTitle } from '../../components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import type { FinanceRecords } from './useFinanceData'
import { money } from './shared'

export default function MoneyTab({ summary, split, allFairs }: { summary: FinanceRecords['summary']; split: FinanceRecords['profitSplit']; allFairs: boolean }) {
  const figures: [string, number, string][] = [
    ['Store retained revenue', summary.storeRetainedPaise, 'border-t-teal-500'],
    ['Partner earnings', summary.partnerEarningsPaise, 'border-t-violet-500'],
    ['Business expenses', summary.overheadPaise, 'border-t-rose-500'],
    ['Paid short (store loss)', summary.shortPaidPaise, 'border-t-amber-500'],
    ['Operating result', summary.operatingResultPaise, summary.operatingResultPaise < 0 ? 'border-t-rose-500' : 'border-t-emerald-500'],
  ]
  const count = split.members.length
  const sum = (pick: (member: FinanceRecords['profitSplit']['members'][number]) => number) => split.members.reduce((total, member) => total + pick(member), 0)
  return <div className="grid gap-6">
    <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5" aria-label="Money summary">
      {figures.map(([label, paise, accent]) => <Card key={label} className={`gap-1 border-t-4 ${accent}`}>
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className={`text-2xl font-semibold tabular-nums ${label === 'Operating result' ? (paise < 0 ? 'text-rose-700' : 'text-emerald-700') : ''}`}>{money(paise)}</p>
      </Card>)}
    </section>
    <Card>
      <CardHeader>
        <CardTitle>Profit split</CardTitle>
        <CardDescription>
          {count === 0
            ? 'Mark the OnlyCartoons members in Partners → Partners (Edit, then tick “OnlyCartoons member”). Their profit split shows here.'
            : `Each member keeps the earnings from their own books. The operating result${allFairs ? ' of all fairs' : ' of this fair'} (${money(split.sharedProfitPaise)}) is split equally between ${count} ${count === 1 ? 'member' : 'members'}.`}
        </CardDescription>
      </CardHeader>
      {count > 0 && <Table aria-label="Profit split">
        <TableHeader><TableRow>
          <TableHead>Member</TableHead><TableHead className="text-right">Own book sales</TableHead>
          <TableHead className="text-right">Share of profit</TableHead><TableHead className="text-right">Total</TableHead>
        </TableRow></TableHeader>
        <TableBody>{split.members.map((member) => <TableRow key={member.partnerId}>
          <TableCell className="font-medium">{member.name}</TableCell>
          <TableCell className="text-right tabular-nums">{money(member.ownSalesPaise)}</TableCell>
          <TableCell className={`text-right tabular-nums ${member.profitSharePaise < 0 ? 'text-rose-700' : ''}`}>{money(member.profitSharePaise)}</TableCell>
          <TableCell className="text-right font-semibold tabular-nums">{money(member.totalPaise)}</TableCell>
        </TableRow>)}</TableBody>
        <TableFooter><TableRow>
          <TableCell>Total</TableCell>
          <TableCell className="text-right tabular-nums">{money(sum((member) => member.ownSalesPaise))}</TableCell>
          <TableCell className="text-right tabular-nums">{money(sum((member) => member.profitSharePaise))}</TableCell>
          <TableCell className="text-right tabular-nums">{money(sum((member) => member.totalPaise))}</TableCell>
        </TableRow></TableFooter>
      </Table>}
    </Card>
  </div>
}
