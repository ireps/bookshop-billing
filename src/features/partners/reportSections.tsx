import { useState, type ReactNode } from 'react'
import BarChart from '../../components/BarChart'
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card'
import { Button } from '../../components/ui/button'
import { Badge, StatusBadge } from '../../components/ui/badge'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { useAppStore } from '../../stores/appStore'
import BillViewDialog from '../sales/BillViewDialog'
import { ReportActions } from '../finance/reportParts'
import { shortDate } from '../finance/reportFiles'
import { money } from './reportFormat'
import { salesDaysCsv, scopedBillsCsv, type SalesDay, type ScopedBill } from '../../services/creatorReport'

const num = 'text-right tabular-nums'
const sum = <T,>(list: T[], pick: (item: T) => number) => list.reduce((total, item) => total + pick(item), 0)

/** A row of headline numbers. */
export function Tiles({ items, label }: { items: [string, ReactNode, string?][]; label: string }) {
  // One panel with thin dividers rather than a box per figure.
  return <dl aria-label={label} className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-4">
    {items.map(([title, value, note]) => <div key={title} className="grid content-start gap-0.5 bg-card p-3">
      <dt className="text-xs text-muted-foreground">{title}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
      {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
    </div>)}
    {/* Empty cells fill the last row, so no grey gap shows: two across on a phone, four on wider screens. */}
    {Array.from({ length: (4 - (items.length % 4)) % 4 }, (_, index) => <div key={`fill-${index}`} aria-hidden
      className={index < (items.length % 2) ? 'bg-card' : 'hidden bg-card sm:block'} />)}
  </dl>
}

/** Sold out / Low labels, as on Inventory → Stock. */
export function StockBadge({ left }: { left: number }) {
  return left <= 0 ? <Badge variant="destructive">Sold out</Badge> : left <= 2 ? <Badge variant="warning">Low</Badge> : null
}

/** Sales day by day with running totals, and a chart above. */
export function SalesDays({ days, showMoney, name, onMessage }: { days: SalesDay[]; showMoney: boolean; name: string; onMessage: (text: string) => void }) {
  if (days.length === 0) return <Card><CardContent><p className="text-sm text-muted-foreground">No sales in this period.</p></CardContent></Card>
  return <Card>
    <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
      <CardTitle>Sales by day</CardTitle>
      <ReportActions name={`${name} sales by day`} onMessage={onMessage} csv={() => salesDaysCsv(days, showMoney)} />
    </CardHeader>
    <CardContent className="grid gap-4">
      <BarChart label="Net sales by day" format={money} bars={days.map((day) => ({ key: day.date, label: shortDate(day.date), value: day.netSalePaise }))} />
      <Table aria-label="Sales by day">
        <TableHeader><TableRow><TableHead>Day</TableHead><TableHead className="text-right">Bills</TableHead><TableHead className="text-right">Copies</TableHead><TableHead className="text-right">Sales</TableHead>{showMoney && <TableHead className="text-right">Earnings</TableHead>}</TableRow></TableHeader>
        <TableBody>{days.map((day) => <TableRow key={day.date}>
          <TableCell className="whitespace-nowrap">{day.date}</TableCell>
          <TableCell className={num}>{day.bills}</TableCell>
          <TableCell className={num}>{day.copies}<div className="text-xs text-muted-foreground">{day.copiesToDate} so far</div></TableCell>
          <TableCell className={num}>{money(day.netSalePaise)}<div className="text-xs text-muted-foreground">{money(day.salesToDatePaise)} so far</div></TableCell>
          {showMoney && <TableCell className={num}>{money(day.earningsPaise)}</TableCell>}
        </TableRow>)}</TableBody>
        <TableFooter><TableRow><TableCell>Total</TableCell><TableCell className={num}>{sum(days, (day) => day.bills)}</TableCell><TableCell className={num}>{sum(days, (day) => day.copies)}</TableCell><TableCell className={num}>{money(sum(days, (day) => day.netSalePaise))}</TableCell>{showMoney && <TableCell className={num}>{money(sum(days, (day) => day.earningsPaise))}</TableCell>}</TableRow></TableFooter>
      </Table>
    </CardContent>
  </Card>
}

const PAGE = 100

/** Shows a long list 100 rows at a time, so thousands of bills don't slow the iPad down. */
export function ShowMore({ shown, total, onMore }: { shown: number; total: number; onMore: () => void }) {
  if (shown >= total) return null
  const next = Math.min(PAGE, total - shown)
  return <div className="flex justify-center"><Button variant="outline" onClick={onMore}>Show {next} more ({total - shown} not shown)</Button></div>
}

/** The bills with these books on them (only these books' copies and amount). Tap one to see it; Edit opens it in Sales. */
export function ScopedBills({ bills, name, onMessage, filter }: { bills: ScopedBill[]; name: string; onMessage: (text: string) => void; filter?: ReactNode }) {
  const openBillForEdit = useAppStore((state) => state.openBillForEdit)
  const [open, setOpen] = useState<ScopedBill>()
  const [limit, setLimit] = useState(PAGE)
  return <Card>
    <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
      <CardTitle>{bills.length} {bills.length === 1 ? 'bill' : 'bills'}</CardTitle>
      <ReportActions name={`${name} bills`} onMessage={onMessage} csv={() => scopedBillsCsv(bills)} />
    </CardHeader>
    <CardContent className="grid gap-4">
      {filter}
      {bills.length === 0 ? <p className="text-sm text-muted-foreground">No bills in this period.</p> : <Table aria-label="Bills with these books">
        <TableHeader><TableRow><TableHead>Bill</TableHead><TableHead>Date</TableHead><TableHead>Books</TableHead><TableHead className="text-right">Copies</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
        <TableBody>{bills.slice(0, limit).map((bill) => <TableRow key={bill.billId}>
          <TableCell className="font-medium"><button type="button" className="min-h-11 cursor-pointer text-left" aria-label={`Open bill ${bill.label}`} onClick={() => setOpen(bill)}>{bill.label}</button>
            <div className="flex flex-wrap gap-1 text-xs font-normal text-muted-foreground">{bill.fairName}{bill.status !== 'posted' && <StatusBadge status={bill.status} />}</div></TableCell>
          <TableCell className="whitespace-nowrap">{bill.date}</TableCell>
          <TableCell>{bill.titles.join(', ')}</TableCell>
          <TableCell className={num}>{bill.copies}{bill.returnedCopies > 0 && <div className="text-xs text-muted-foreground">{bill.returnedCopies} returned</div>}</TableCell>
          <TableCell className={num}>{money(bill.amountPaise)}</TableCell>
        </TableRow>)}</TableBody>
      </Table>}
      <ShowMore shown={limit} total={bills.length} onMore={() => setLimit((value) => value + PAGE)} />
    </CardContent>
    {open && <BillViewDialog bill={open.record} editBlocked={false} onClose={() => setOpen(undefined)} onEdit={() => { setOpen(undefined); openBillForEdit(open.billId) }} />}
  </Card>
}
