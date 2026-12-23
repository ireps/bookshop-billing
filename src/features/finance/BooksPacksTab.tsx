
import { useCameBack, useSessionState } from '../../lib/useSessionState'
import { BookLink, PartnerLink } from '../../components/EntityLinks'
import BarChart from '../../components/BarChart'
import SearchBox from '../../components/SearchBox'
import { Card, CardDescription, CardHeader, CardTitle } from '../../components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { booksCsv, packsCsv, type BookShareRow } from '../../services/financeReports'
import type { FinanceRecords } from './useFinanceData'
import { money } from './shared'
import { ReportActions } from './reportParts'

export default function BooksPacksTab({ report, scope, onMessage }: { report: FinanceRecords['report']; scope: string; onMessage: (text: string) => void }) {
  const [search, setSearch] = useSessionState('finance.bookSearch', '', useCameBack())
  const term = search.trim().toLowerCase()
  const books = report.books.filter((row) => !term || `${row.title} ${row.supplierName}`.toLowerCase().includes(term))
  const total = (pick: (row: BookShareRow) => number) => books.reduce((sum, row) => sum + pick(row), 0)
  const top = report.books.filter((row) => row.quantity > 0).slice(0, 10)
  return <div className="grid gap-6 printable">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold">Books & packs · {scope}</h2>
        <p className="text-sm text-muted-foreground">Copies and money per book and per combo pack, after returns.</p>
      </div>
    </div>
    {top.length > 0 && <Card>
      <CardHeader><CardTitle>Best sellers</CardTitle><CardDescription>Copies sold, top {top.length}.</CardDescription></CardHeader>
      <BarChart horizontal label="Copies sold by book" format={(value) => `${value} ${value === 1 ? 'copy' : 'copies'}`} bars={top.map((row) => ({ key: row.bookSupplyId, label: row.title, value: row.quantity }))} />
    </Card>}
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div><CardTitle>Combo packs</CardTitle><CardDescription>Packs sold and how their money splits.</CardDescription></div>
        <ReportActions name="combo-packs" csv={() => packsCsv(report.packs)} onMessage={onMessage} />
      </CardHeader>
      {report.packs.length === 0 ? <p className="text-sm text-muted-foreground">No combo packs sold yet.</p> : <div className="overflow-x-auto"><Table aria-label="Combo packs sold">
        <TableHeader><TableRow>
          <TableHead>Pack</TableHead><TableHead className="text-right">Bills</TableHead><TableHead className="text-right">Packs sold</TableHead>
          <TableHead className="text-right">Net sales</TableHead><TableHead className="text-right">OnlyCartoons share</TableHead><TableHead className="text-right">Partner earnings</TableHead>
        </TableRow></TableHeader>
        <TableBody>{report.packs.map((row) => <TableRow key={row.comboPackId}>
          <TableCell className="font-medium">{row.name}</TableCell>
          <TableCell className="text-right tabular-nums">{row.bills}</TableCell>
          <TableCell className="text-right tabular-nums">{row.packsSold}</TableCell>
          <TableCell className="text-right tabular-nums">{money(row.netSalePaise)}</TableCell>
          <TableCell className="text-right tabular-nums">{money(row.storeSharePaise)}</TableCell>
          <TableCell className="text-right tabular-nums">{money(row.partnerEarningsPaise)}</TableCell>
        </TableRow>)}</TableBody>
      </Table></div>}
    </Card>
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div><CardTitle>Books</CardTitle><CardDescription>“In packs” counts the copies sold inside combo packs.</CardDescription></div>
        <ReportActions name="books" csv={() => booksCsv(books)} onMessage={onMessage} />
      </CardHeader>
      <div className="no-print sm:max-w-sm"><SearchBox value={search} onChange={setSearch} label="Search book or supplier" /></div>
      {report.books.length === 0 ? <p className="text-sm text-muted-foreground">No books sold yet.</p>
        : books.length === 0 ? <p className="text-sm text-muted-foreground">No books match this search.</p>
          : <div className="overflow-x-auto"><Table aria-label="Books by sales">
            <TableHeader><TableRow>
              <TableHead>Book</TableHead><TableHead>Supplier</TableHead><TableHead className="text-right">Copies</TableHead><TableHead className="text-right">In packs</TableHead>
              <TableHead className="text-right">Net sales</TableHead><TableHead className="text-right">OnlyCartoons share</TableHead><TableHead className="text-right">Partner earnings</TableHead>
            </TableRow></TableHeader>
            <TableBody>{books.map((row) => <TableRow key={row.bookSupplyId}>
              <TableCell className="font-medium">{row.bookId ? <BookLink bookId={row.bookId} title={row.title} className="min-h-11" /> : row.title}</TableCell>
              <TableCell className="text-muted-foreground">{row.supplierId ? <PartnerLink partnerId={row.supplierId} name={row.supplierName} /> : row.supplierName}</TableCell>
              <TableCell className="text-right tabular-nums">{row.quantity}</TableCell>
              <TableCell className="text-right tabular-nums">{row.inPacks || '–'}</TableCell>
              <TableCell className="text-right tabular-nums">{money(row.netSalePaise)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(row.storeSharePaise)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(row.partnerEarningsPaise)}</TableCell>
            </TableRow>)}</TableBody>
            <TableFooter><TableRow>
              <TableCell colSpan={2}>Total</TableCell>
              <TableCell className="text-right tabular-nums">{total((row) => row.quantity)}</TableCell>
              <TableCell className="text-right tabular-nums">{total((row) => row.inPacks)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(total((row) => row.netSalePaise))}</TableCell>
              <TableCell className="text-right tabular-nums">{money(total((row) => row.storeSharePaise))}</TableCell>
              <TableCell className="text-right tabular-nums">{money(total((row) => row.partnerEarningsPaise))}</TableCell>
            </TableRow></TableFooter>
          </Table></div>}
    </Card>
  </div>
}
