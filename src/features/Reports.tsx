import { useEffect, useState } from 'react'
import { repository } from '../db/localRepository'
import {
  ReportService, billsCsv, booksSoldCsv, partnerStatementCsv, salesByDayCsv, stockCsv,
  type BookSoldRow, type FairCloseSummary, type PartnerStatement, type SalesDayRow, type StockRow,
} from '../services/reports'
import { deliverBackup } from '../services/backup'
import { sortByName } from '../domain/alphabetFilter'
import { todayLocal } from '../domain/dates'
import type { EntityEnvelope } from '../types/domain'
import Field from '../components/Field'
import Tabs from '../components/Tabs'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card, CardFooter, CardHeader, CardTitle } from '../components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../components/ui/table'

type Report = 'books' | 'days' | 'stock' | 'partner' | 'close'
type Partner = Extract<EntityEnvelope, { type: 'Partner' }>
type Fair = Extract<EntityEnvelope, { type: 'Fair' }>
type FairClosing = Extract<EntityEnvelope, { type: 'FairClosing' }>

interface Props {
  /** Finance's fair filter; empty means every fair. */
  fairId: string
  onMessage: (message: string) => void
  onError: (error: string) => void
}

const money = (paise: number) => `₹${(paise / 100).toFixed(2)}`
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
interface Loaded { key: string; booksSold?: BookSoldRow[]; days?: SalesDayRow[]; stock?: StockRow[]; statement?: PartnerStatement; closeSummary?: FairCloseSummary }

const REPORTS: readonly (readonly [Report, string])[] = [['books', 'Books sold'], ['days', 'Sales by day'], ['stock', 'Stock'], ['partner', 'Partner statement'], ['close', 'Fair close summary']]

const service = new ReportService(repository)

export default function Reports({ fairId, onMessage, onError, initialPartnerId = '' }: Props & { initialPartnerId?: string }) {
  const [report, setReport] = useState<Report>(initialPartnerId ? 'partner' : 'books')
  const [partners, setPartners] = useState<Partner[]>([])
  const [fairs, setFairs] = useState<Fair[]>([])
  const [closings, setClosings] = useState<FairClosing[]>([])
  const [partnerId, setPartnerId] = useState(initialPartnerId)
  const [closeId, setCloseId] = useState('')
  // Rows are tagged with what they were loaded for, so a slow reload never shows or downloads the previous fair's or partner's rows.
  const [loaded, setLoaded] = useState<Loaded>({ key: '' })

  useEffect(() => {
    void Promise.all([
      repository.getAll('Partner') as Promise<Partner[]>,
      repository.getAll('Fair') as Promise<Fair[]>,
      repository.getAll('FairClosing') as Promise<FairClosing[]>,
    ]).then(([nextPartners, nextFairs, nextClosings]) => {
      setPartners(nextPartners)
      setFairs(nextFairs)
      setClosings(nextClosings.sort((left, right) => right.businessDate.localeCompare(left.businessDate)))
    })
  }, [])

  const fair = fairId || undefined
  const shownClosings = closings.filter((close) => !fair || close.fairId === fair)
  const chosenCloseId = shownClosings.some((close) => close.id === closeId) ? closeId : shownClosings[0]?.id ?? ''

  const key = [report, fair ?? '', partnerId, chosenCloseId].join('|')
  useEffect(() => {
    let cancelled = false
    const load = async (): Promise<Omit<Loaded, 'key'>> => {
      if (report === 'books') return { booksSold: await service.booksSold(fair) }
      if (report === 'days') return { days: await service.salesByDay(fair) }
      if (report === 'stock') return { stock: await service.stockReport(fair) }
      if (report === 'partner') return { statement: partnerId ? await service.partnerStatement(partnerId, fair) : undefined }
      return { closeSummary: chosenCloseId ? await service.fairCloseSummary(chosenCloseId) : undefined }
    }
    load()
      .then((result) => { if (!cancelled) setLoaded({ key, ...result }) })
      .catch((caught) => onError(caught instanceof Error ? caught.message : 'Report could not be loaded'))
    return () => { cancelled = true }
  }, [key, report, fair, partnerId, chosenCloseId, onError])
  const current: Loaded = loaded.key === key ? loaded : { key }
  const { booksSold, days, stock, statement, closeSummary } = current

  async function download(csv: string, name: string) {
    // The byte-order mark lets Excel read ₹ and other non-English letters correctly.
    const result = await deliverBackup(new Blob([`\ufeff${csv}`], { type: 'text/csv' }), `${name}-${todayLocal()}.csv`)
    if (result !== 'cancelled') onMessage(`${name}.csv ${result === 'shared' ? 'shared' : 'downloaded'}.`)
  }

  function downloadCurrent() {
    if (report === 'books' && booksSold) void download(booksSoldCsv(booksSold), 'books-sold')
    if (report === 'days' && days) void download(salesByDayCsv(days), 'sales-by-day')
    if (report === 'stock' && stock) void download(stockCsv(stock), 'stock')
    if (report === 'partner' && statement) void download(partnerStatementCsv(statement), `statement-${statement.partnerName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`)
  }

  const fairName = (id: string) => fairs.find((item) => item.id === id)?.name ?? 'Unknown fair'
  const partnerName = (id: string) => partners.find((item) => item.id === id)?.name ?? 'Unknown partner'
  const lowRows = stock?.filter((row) => row.low) ?? []
  const reorder = [...new Set(lowRows.map((row) => row.supplierId))].sort((left, right) => partnerName(left).localeCompare(partnerName(right)))

  const hasCsv = Boolean(booksSold ?? days ?? stock ?? statement)
  const footer = (withCsv: boolean) => <CardFooter className="no-print">
    {withCsv && <Button variant="outline" disabled={!hasCsv} onClick={downloadCurrent}>Download CSV</Button>}
    <Button variant="outline" onClick={() => void billsCsv(repository, fair).then((csv) => download(csv, 'bills'))}>Download all bills (CSV)</Button>
  </CardFooter>
  const empty = (text: string) => <p className="text-sm text-muted-foreground">{text}</p>
  const num = 'text-right tabular-nums'

  return <div className="grid gap-6">
    <Tabs tabs={REPORTS} value={report} onChange={setReport} label="Report" />
    <p className="text-sm text-muted-foreground no-print">{fair ? `For ${fairName(fair)}.` : 'For all fairs.'} Choose a fair at the top to narrow the report. CSV files show money in rupees.</p>

    {report === 'books' && <Card>
      <CardHeader><CardTitle>Books sold</CardTitle></CardHeader>
      <Table aria-label="Books sold">
        <TableHeader><TableRow><TableHead>Book</TableHead><TableHead>Creator</TableHead><TableHead>Supplied by</TableHead><TableHead className="text-right">Copies</TableHead><TableHead className="text-right">Net sales</TableHead><TableHead className="text-right">Partner earnings</TableHead></TableRow></TableHeader>
        <TableBody>{booksSold?.map((row) => <TableRow key={row.bookSupplyId}><TableCell className="font-medium">{row.title}</TableCell><TableCell>{row.creatorName}</TableCell><TableCell>{row.supplierName}</TableCell><TableCell className={num}>{row.quantity}</TableCell><TableCell className={num}>{money(row.netSalePaise)}</TableCell><TableCell className={num}>{money(row.partnerEarningsPaise)}</TableCell></TableRow>)}</TableBody>
      </Table>
      {booksSold?.length === 0 && empty('No books sold yet.')}
      {footer(true)}
    </Card>}

    {report === 'days' && <Card>
      <CardHeader><CardTitle>Sales by day</CardTitle></CardHeader>
      <Table aria-label="Sales by day">
        <TableHeader><TableRow><TableHead>Date</TableHead><TableHead className="text-right">Bills</TableHead><TableHead className="text-right">Gross MRP</TableHead><TableHead className="text-right">Billed</TableHead><TableHead className="text-right">Cash</TableHead><TableHead className="text-right">Online</TableHead><TableHead className="text-right">Paid short</TableHead><TableHead className="text-right">Paid extra</TableHead><TableHead className="text-right">Refunds</TableHead><TableHead className="text-right">Net after refunds</TableHead></TableRow></TableHeader>
        <TableBody>{days?.map((row) => <TableRow key={row.date}><TableCell className="whitespace-nowrap">{row.date}</TableCell><TableCell className={num}>{row.billCount}</TableCell><TableCell className={num}>{money(row.grossMrpPaise)}</TableCell><TableCell className={num}>{money(row.netSalePaise)}</TableCell><TableCell className={num}>{money(row.cashPaise)}</TableCell><TableCell className={num}>{money(row.onlinePaise)}</TableCell><TableCell className={num}>{row.shortPaise ? money(row.shortPaise) : ''}</TableCell><TableCell className={num}>{row.extraPaise ? money(row.extraPaise) : ''}</TableCell><TableCell className={num}>{row.refundsPaise ? money(row.refundsPaise) : ''}</TableCell><TableCell className={num}>{money(row.netSalePaise - row.refundsPaise - row.shortPaise + row.extraPaise)}</TableCell></TableRow>)}</TableBody>
      </Table>
      {days?.length === 0 && empty('No sales yet.')}
      {footer(true)}
    </Card>}

    {report === 'stock' && <>
      <Card>
        <CardHeader><CardTitle>Stock</CardTitle></CardHeader>
        <Table aria-label="Stock">
          <TableHeader><TableRow><TableHead>Book</TableHead><TableHead>Supplied by</TableHead><TableHead className="text-right">In stock</TableHead><TableHead className="text-right">Alert at</TableHead><TableHead><span className="sr-only">Status</span></TableHead></TableRow></TableHeader>
          <TableBody>{stock?.map((row) => <TableRow key={row.bookSupplyId} className={row.low ? 'low-stock bg-warning/10' : ''}><TableCell className="font-medium">{row.title}</TableCell><TableCell>{row.supplierName}</TableCell><TableCell className={num}>{row.quantity}</TableCell><TableCell className={num}>{row.threshold}</TableCell><TableCell>{row.low ? <Badge variant="warning">Low</Badge> : ''}</TableCell></TableRow>)}</TableBody>
        </Table>
        {stock?.length === 0 && empty('No stock received yet.')}
        {footer(true)}
      </Card>
      {reorder.length > 0 && <Card>
        <CardHeader><CardTitle>Reorder list</CardTitle></CardHeader>
        {reorder.map((supplierId) => <div key={supplierId} className="grid gap-1"><strong className="text-sm">{partnerName(supplierId)}</strong>
          <ul className="list-disc pl-5 text-sm text-muted-foreground">{lowRows.filter((row) => row.supplierId === supplierId).map((row) => <li key={row.bookSupplyId}>{row.title}: {row.quantity} left</li>)}</ul>
        </div>)}
      </Card>}
    </>}

    {report === 'partner' && <Card>
      <CardHeader><CardTitle>Partner statement</CardTitle></CardHeader>
      <Field label="Partner" className="no-print sm:max-w-sm"><select value={partnerId} onChange={(event) => setPartnerId(event.target.value)}>
        <option value="">Choose a partner</option>
        {sortByName(partners, (partner) => partner.name).map((partner) => <option key={partner.id} value={partner.id}>{partner.name}</option>)}
      </select></Field>
      {statement && <Table aria-label="Partner statement">
        <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Fair</TableHead><TableHead>What</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Balance</TableHead></TableRow></TableHeader>
        <TableBody>{statement.rows.map((row, index) => <TableRow key={index}><TableCell className="whitespace-nowrap">{row.date}</TableCell><TableCell>{row.fairName}</TableCell><TableCell>{row.description}</TableCell><TableCell className={num}>{money(row.amountPaise)}</TableCell><TableCell className={num}>{money(row.balancePaise)}</TableCell></TableRow>)}</TableBody>
        <TableFooter><TableRow><TableCell colSpan={4}>{statement.balancePaise >= 0 ? `OnlyCartoons owes ${statement.partnerName}` : `${statement.partnerName} owes OnlyCartoons`}</TableCell><TableCell className={num}>{money(Math.abs(statement.balancePaise))}</TableCell></TableRow></TableFooter>
      </Table>}
      {footer(true)}
    </Card>}

    {report === 'close' && <Card className="print:border-0 print:shadow-none">
      <CardHeader><CardTitle className="no-print">Fair close summary</CardTitle></CardHeader>
      {shownClosings.length === 0 ? empty('No fair has been closed yet.') : <Field label="Fair closing" className="no-print sm:max-w-sm"><select value={chosenCloseId} onChange={(event) => setCloseId(event.target.value)}>
        {shownClosings.map((close) => <option key={close.id} value={close.id}>{fairName(close.fairId)} · {close.businessDate}</option>)}
      </select></Field>}
      {closeSummary && <article className="printable fair-close-print grid gap-3">
        <h2 className="text-base font-semibold">Fair close: {closeSummary.fairName}</h2>
        <p className="text-sm text-muted-foreground">Closed {closeSummary.date}{closeSummary.nextFairName ? ` · stock carried to ${closeSummary.nextFairName}` : ''} · {closeSummary.reason}</p>
        <p className="text-sm">{plural(closeSummary.sales.billCount, 'bill', 'bills')} · {plural(closeSummary.sales.booksSold, 'book', 'books')} sold · net sales {money(closeSummary.sales.netSalePaise)}</p>
        <Table aria-label="Fair close summary">
          <TableHeader><TableRow><TableHead>Book</TableHead><TableHead>Supplied by</TableHead><TableHead className="text-right">Returned</TableHead><TableHead className="text-right">Carried</TableHead><TableHead className="text-right">Damaged</TableHead><TableHead className="text-right">Missing</TableHead></TableRow></TableHeader>
          <TableBody>{closeSummary.rows.map((row) => <TableRow key={row.bookSupplyId}><TableCell className="font-medium">{row.title}</TableCell><TableCell>{row.supplierName}</TableCell><TableCell className={num}>{row.returned}</TableCell><TableCell className={num}>{row.carried}</TableCell><TableCell className={num}>{row.damaged}</TableCell><TableCell className={num}>{row.missing}</TableCell></TableRow>)}</TableBody>
          <TableFooter><TableRow><TableCell colSpan={2}>Total</TableCell><TableCell className={num}>{closeSummary.totals.returned}</TableCell><TableCell className={num}>{closeSummary.totals.carried}</TableCell><TableCell className={num}>{closeSummary.totals.damaged}</TableCell><TableCell className={num}>{closeSummary.totals.missing}</TableCell></TableRow></TableFooter>
        </Table>
        <p className="mt-12 text-sm">Checked by: ____________________ Date: __________</p>
      </article>}
      <CardFooter className="no-print">
        <Button variant="outline" onClick={() => void billsCsv(repository, fair).then((csv) => download(csv, 'bills'))}>Download all bills (CSV)</Button>
        <Button disabled={!closeSummary} onClick={() => window.print()}>Print</Button>
      </CardFooter>
    </Card>}
  </div>
}
