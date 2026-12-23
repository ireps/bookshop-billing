import { useState } from 'react'
import { Wallet } from 'lucide-react'
import BarChart from '../../components/BarChart'
import PinLock from '../../components/PinLock'
import { Button } from '../../components/ui/button'
import { StatusBadge } from '../../components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { repository } from '../../db/localRepository'
import { creatorBooksCsv, type CreatorReport } from '../../services/creatorReport'
import { partnerStatementCsv } from '../../services/reports'
import { SettingsService } from '../../services/settings'
import { BookLink as Link } from '../../components/EntityLinks'
import { ReportActions } from '../finance/reportParts'
import { shortDate } from '../finance/reportFiles'
import { StockBadge, Tiles } from './reportSections'
import { balanceText, money } from './reportFormat'

const num = 'text-right tabular-nums'
const sum = <T,>(list: T[], pick: (item: T) => number) => list.reduce((total, item) => total + pick(item), 0)

export function CreatorSummary({ report, scope, showMoney, hasPin, onShowMoney }: {
  report: CreatorReport; scope: string; showMoney: boolean; hasPin: boolean; onShowMoney: () => void; onOpenPartner: (partnerId: string) => void
}) {
  const { summary } = report
  const throughOthers = report.books.filter((book) => book.paidToOthers.length > 0)
  const best = report.books.filter((book) => book.sold > 0).sort((left, right) => right.sold - left.sold).slice(0, 5)
  return <div className="grid gap-4">
    <p className="text-sm text-muted-foreground">{scope}</p>
    <Tiles label="Summary figures" items={[
      ['Books', summary.books], ['Received', summary.received], ['Sold', summary.sold], ['Left', summary.left],
      ['Net sales', money(summary.netSalePaise)],
      ...(showMoney ? [['Earnings', money(summary.earningsPaise)], ['Paid', money(summary.paidPaise)], ['Balance', balanceText(summary.balancePaise)]] as [string, string][] : []),
    ]} />
    {!showMoney && hasPin && <div><Button variant="outline" onClick={onShowMoney}><Wallet aria-hidden />Show earnings and balance (Finance PIN)</Button></div>}
    {throughOthers.length > 0 && <p className="text-sm text-muted-foreground">
      {throughOthers.map((book) => `${book.title} is also sold through ${book.paidToOthers.join(' and ')}`).join('. ')}. Those copies count here; their earnings are on {throughOthers.length === 1 && throughOthers[0].paidToOthers.length === 1 ? 'that partner’s' : 'those partners’'} page.
    </p>}
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>Sales by day</CardTitle></CardHeader>
        <CardContent>{report.days.length === 0 ? <p className="text-sm text-muted-foreground">No sales in this period.</p>
          : <BarChart label="Net sales by day" format={money} bars={report.days.map((day) => ({ key: day.date, label: shortDate(day.date), value: day.netSalePaise }))} />}</CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Best sellers</CardTitle></CardHeader>
        <CardContent>{best.length === 0 ? <p className="text-sm text-muted-foreground">Nothing sold in this period.</p>
          : <ul className="grid gap-1">{best.map((book) => <li key={book.bookId} className="flex items-center justify-between gap-3">
            <Link bookId={book.bookId} title={book.title} className="min-h-11 font-medium" />
            <span className="text-sm tabular-nums text-muted-foreground">{book.sold} sold · {book.left} left</span>
          </li>)}</ul>}</CardContent>
      </Card>
    </div>
  </div>
}

export function CreatorBooks({ report, showMoney, onMessage }: { report: CreatorReport; showMoney: boolean; onMessage: (text: string) => void }) {
  const rows = report.books
  return <Card>
    <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
      <CardTitle>{rows.length} {rows.length === 1 ? 'book' : 'books'}</CardTitle>
      <ReportActions name={`${report.name} books`} onMessage={onMessage} csv={() => creatorBooksCsv(rows, showMoney)} />
    </CardHeader>
    <CardContent>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">No books yet. Add one under Details &amp; prices.</p> : <Table aria-label={`${report.name}’s books`}>
        <TableHeader><TableRow><TableHead>Book</TableHead><TableHead className="text-right">Received</TableHead><TableHead className="text-right">Sold</TableHead><TableHead className="text-right">Left</TableHead><TableHead className="text-right">Sales</TableHead>{showMoney && <TableHead className="text-right">Earnings</TableHead>}</TableRow></TableHeader>
        <TableBody>{rows.map((row) => <TableRow key={row.bookId}>
          <TableCell>
            <Link bookId={row.bookId} title={row.title} className="min-h-11 font-medium" />
            <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              {row.mrpPaise === undefined ? 'No price yet' : `MRP ${money(row.mrpPaise)}${row.salePricePaise !== undefined && row.salePricePaise !== row.mrpPaise ? ` · sells for ${money(row.salePricePaise)}` : ''}`}
              {row.role === 'supplier' && <span>· by {row.creatorName}</span>}
              {row.paidToOthers.length > 0 && <span>· also through {row.paidToOthers.join(', ')}</span>}
              {!row.active && <StatusBadge status="inactive" />}
            </div>
          </TableCell>
          <TableCell className={num}>{row.received}</TableCell>
          <TableCell className={num}>{row.sold}</TableCell>
          <TableCell className={num}>{row.left}<div><StockBadge left={row.left} /></div></TableCell>
          <TableCell className={num}>{money(row.netSalePaise)}</TableCell>
          {showMoney && <TableCell className={num}>{money(row.earningsPaise)}</TableCell>}
        </TableRow>)}</TableBody>
        <TableFooter><TableRow><TableCell>Total</TableCell><TableCell className={num}>{sum(rows, (row) => row.received)}</TableCell><TableCell className={num}>{sum(rows, (row) => row.sold)}</TableCell><TableCell className={num}>{sum(rows, (row) => row.left)}</TableCell><TableCell className={num}>{money(sum(rows, (row) => row.netSalePaise))}</TableCell>{showMoney && <TableCell className={num}>{money(sum(rows, (row) => row.earningsPaise))}</TableCell>}</TableRow></TableFooter>
      </Table>}
    </CardContent>
  </Card>
}

export function CreatorMoney({ report, scope, locked, onUnlock, onRecordPayment, onMessage }: {
  report: CreatorReport; scope: string; locked: boolean; onUnlock: () => void; onRecordPayment: () => void; onMessage: (text: string) => void
}) {
  const [limit, setLimit] = useState(100)
  if (locked) {
    const settings = new SettingsService(repository)
    return <PinLock verify={(pin) => settings.verifyPin(pin)} onUnlock={onUnlock} onReset={(confirmation) => settings.resetPin(confirmation)} />
  }
  const { money: figures } = report
  // Newest entries first on screen is not how a statement reads, so the running balance stays in date order; long ones show the latest entries.
  const hidden = Math.max(0, figures.statement.length - limit)
  return <div className="grid gap-4">
    <p className="text-sm text-muted-foreground">{scope}</p>
    <Tiles label="Money figures" items={[
      ['Earnings', money(figures.earningsPaise), 'From their books sold, less returns'],
      ['Charges', money(figures.chargesPaise), 'Costs charged to them'],
      ['Paid to them', money(figures.paidPaise)],
      ['Balance', balanceText(figures.balancePaise), figures.receivedPaise ? `Includes ${money(figures.receivedPaise)} received from them` : undefined],
    ]} />
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>Statement</CardTitle>
        <ReportActions name={`${report.name} statement`} onMessage={onMessage} csv={() => partnerStatementCsv({ partnerName: report.name, rows: figures.statement, balancePaise: figures.balancePaise })}>
          <Button onClick={onRecordPayment}><Wallet aria-hidden />Record payment</Button>
        </ReportActions>
      </CardHeader>
      <CardContent>
        {hidden > 0 && <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>{hidden} earlier {hidden === 1 ? 'entry' : 'entries'} not shown. Download CSV has them all.</span>
          <Button variant="outline" onClick={() => setLimit((value) => value + 100)}>Show {Math.min(100, hidden)} earlier</Button>
        </div>}
        {figures.statement.length === 0 ? <p className="text-sm text-muted-foreground">Nothing owed or paid in this period.</p> : <Table aria-label="Statement">
          <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>What</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Balance</TableHead></TableRow></TableHeader>
          <TableBody>{figures.statement.slice(hidden).map((row, index) => <TableRow key={`${row.date}-${hidden + index}`}>
            <TableCell className="whitespace-nowrap">{row.date}<div className="text-xs text-muted-foreground">{row.fairName}</div></TableCell>
            <TableCell>{row.description}</TableCell>
            <TableCell className={num}>{money(row.amountPaise)}</TableCell>
            <TableCell className={num}>{money(row.balancePaise)}</TableCell>
          </TableRow>)}</TableBody>
          <TableFooter><TableRow><TableCell colSpan={3}>{balanceText(figures.balancePaise)}</TableCell><TableCell className={num}>{money(figures.balancePaise)}</TableCell></TableRow></TableFooter>
        </Table>}
      </CardContent>
    </Card>
  </div>
}
