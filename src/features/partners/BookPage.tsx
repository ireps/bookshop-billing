import { useEffect, useState } from 'react'
import { Search, Wallet } from 'lucide-react'
import PinLock from '../../components/PinLock'
import { Button } from '../../components/ui/button'
import { StatusBadge } from '../../components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { repository } from '../../db/localRepository'
import { CreatorReportService, type BookReport } from '../../services/creatorReport'
import { SettingsService } from '../../services/settings'
import { useAppStore } from '../../stores/appStore'
import { SalesDays, ScopedBills, StockBadge, Tiles } from './reportSections'
import { money } from './reportFormat'
import Tabs from '../../components/Tabs'
import { BackButton } from '../../components/EntityLinks'
import { sortByName } from '../../domain/alphabetFilter'
import FindDialog from './FindDialog'
import type { Book, Partner } from './usePartnersData'

type Section = 'overview' | 'prices' | 'days' | 'bills' | 'packs'

const num = 'text-right tabular-nums'

/** One book across all fairs: stock per fair, prices, who earned what, sales day by day, bills and combo packs. */
export default function BookPage({ bookId, refreshKey, partners, books, setMessage, setError }: {
  bookId: string; refreshKey: unknown; partners: Partner[]; books: Book[]; setMessage: (text: string) => void; setError: (text: string) => void
}) {
  const openPartner = useAppStore((state) => state.openPartner)
  const openBook = useAppStore((state) => state.openBook)
  const setDestination = useAppStore((state) => state.setDestination)
  // One section at a time, kept in the page's address.
  const addressSection = useAppStore((state) => state.section)
  const setSection = useAppStore((state) => state.setSection)
  const [finding, setFinding] = useState(false)
  const names = { partner: (id: string) => partners.find((item) => item.id === id)?.name, book: (id: string) => books.find((item) => item.id === id)?.title }
  const [report, setReport] = useState<BookReport>()
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    let cancelled = false
    void new CreatorReportService(repository).book(bookId)
      .then((loaded) => { if (!cancelled) { setReport(loaded); setMissing(false) } })
      .catch(() => { if (!cancelled) setMissing(true) })
    return () => { cancelled = true }
  }, [bookId, refreshKey])
  const [hasPin, setHasPin] = useState<boolean>()
  const [unlocked, setUnlocked] = useState(false)
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    let cancelled = false
    void new SettingsService(repository).hasPin().then((value) => { if (!cancelled) setHasPin(value) })
    return () => { cancelled = true }
  }, [])
  const showMoney = hasPin === false || unlocked
  void setError

  if (missing) return <div className="grid gap-3">
    <BackButton fallbackLabel="All partners" onFallback={() => setDestination('partners')} names={names} />
    <p className="text-sm text-muted-foreground">This book was not found. It may have been deleted.</p>
  </div>
  if (!report) return <p className="text-sm text-muted-foreground">Working out the figures…</p>
  const { totals } = report
  const settings = new SettingsService(repository)
  const sections: [Section, string][] = [['overview', 'Overview'], ['prices', 'Prices'], ['days', 'Sales by day'], ['bills', 'Bills'], ...(report.packs.length > 0 ? [['packs', 'Combo packs']] as [Section, string][] : [])]
  const section: Section = sections.some(([key]) => key === addressSection) ? addressSection as Section : 'overview'
  const others = sortByName(books.filter((book) => book.creatorPartnerId === report.creatorId && book.id !== bookId), (book) => book.title)

  return <div className="grid gap-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <BackButton fallbackLabel={report.creatorName} onFallback={() => openPartner(report.creatorId, 'books')} names={names} />
      <Button variant="outline" onClick={() => setFinding(true)}><Search aria-hidden />Find a partner or book</Button>
    </div>
    {finding && <FindDialog partners={partners} books={books} onClose={() => setFinding(false)} />}
    <div className="grid gap-1">
      <h2 className="text-xl font-semibold">{report.title}</h2>
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <span>By <button type="button" className="cursor-pointer font-medium text-foreground underline-offset-4 hover:underline" onClick={() => openPartner(report.creatorId)}>{report.creatorName}</button> · all fairs</span>
        {!report.active && <StatusBadge status="inactive" />}
      </p>
    </div>

    {others.length > 0 && <div role="group" aria-label={`More by ${report.creatorName}`} className="flex gap-2 overflow-x-auto pb-1">
      <span className="shrink-0 self-center text-sm text-muted-foreground">More by {report.creatorName}:</span>
      {others.map((book) => <Button key={book.id} variant="outline" size="sm" className="shrink-0" onClick={() => openBook(book.id)}>{book.title}{!book.active && <span className="text-muted-foreground"> · inactive</span>}</Button>)}
    </div>}

    <Tabs label="Book page sections" tabs={sections} value={section} onChange={setSection} />

    {section === 'overview' && <>
    <Tiles label="Book figures" items={[
      ['Received', totals.received], ['Sold', totals.sold], ['Left', totals.left], ['Net sales', money(totals.netSalePaise)],
      ...(showMoney ? [['OnlyCartoons share', money(totals.storeSharePaise)], ['Partner earnings', money(totals.earningsPaise)]] as [string, string][] : []),
    ]} />
    {!showMoney && hasPin && (asking
      ? <PinLock verify={(pin) => settings.verifyPin(pin)} onUnlock={() => setUnlocked(true)} onReset={(confirmation) => settings.resetPin(confirmation)} />
      : <div><Button variant="outline" onClick={() => setAsking(true)}><Wallet aria-hidden />Show earnings (Finance PIN)</Button></div>)}

      <Card>
        <CardHeader><CardTitle>Stock by fair</CardTitle></CardHeader>
        <CardContent>{report.fairs.length === 0 ? <p className="text-sm text-muted-foreground">No copies received yet.</p> : <Table aria-label="Stock by fair">
          <TableHeader><TableRow><TableHead>Fair</TableHead><TableHead className="text-right">Received</TableHead><TableHead className="text-right">Sold</TableHead><TableHead className="text-right">Left</TableHead></TableRow></TableHeader>
          <TableBody>{report.fairs.map((fair) => <TableRow key={fair.fairId}>
            <TableCell>{fair.fairName}{fair.status === 'closed' && <span className="text-xs text-muted-foreground"> · closed</span>}</TableCell>
            <TableCell className={num}>{fair.received}</TableCell><TableCell className={num}>{fair.sold}</TableCell>
            <TableCell className={num}>{fair.left}{fair.status !== 'closed' && <div><StockBadge left={fair.left} /></div>}</TableCell>
          </TableRow>)}</TableBody>
          <TableFooter><TableRow><TableCell>All fairs</TableCell><TableCell className={num}>{totals.received}</TableCell><TableCell className={num}>{totals.sold}</TableCell><TableCell className={num}>{totals.left}</TableCell></TableRow></TableFooter>
        </Table>}</CardContent>
      </Card>
    {showMoney && report.earnings.length > 0 && <Card>
      <CardHeader><CardTitle>Who earned from this book</CardTitle></CardHeader>
      <CardContent><ul className="grid gap-1 text-sm">{report.earnings.map((item) => <li key={item.partnerId} className="flex justify-between gap-3">
        <button type="button" className="cursor-pointer text-left underline-offset-4 hover:underline" onClick={() => openPartner(item.partnerId)}>{item.name}</button><span className="tabular-nums">{money(item.earningsPaise)}</span>
      </li>)}</ul></CardContent>
    </Card>}
    </>}

    {section === 'prices' && <Card>
        <CardHeader><CardTitle>Prices</CardTitle></CardHeader>
        <CardContent className="grid gap-3">{report.priceLines.length === 0 ? <p className="text-sm text-muted-foreground">No price yet. Add one on {report.creatorName}’s page under Details &amp; prices.</p>
          : report.priceLines.map((line) => <div key={line.supplyId} className="grid gap-1 text-sm">
            <p className="flex flex-wrap items-center gap-2 font-medium">Supplied by <button type="button" className="cursor-pointer underline-offset-4 hover:underline" onClick={() => openPartner(line.supplierId)}>{line.supplierName}</button>{!line.active && <StatusBadge status="inactive" />}</p>
            <p className="text-muted-foreground">MRP {money(line.mrpPaise)} · sells for {money(line.salePricePaise)}{line.fixedPaise !== undefined ? ` · ${line.supplierName} gets ${money(line.fixedPaise)} a copy` : ''}</p>
            {line.history.length > 1 && <ul className="text-xs text-muted-foreground">{line.history.map((price) => <li key={price.effectiveDate}>From {price.effectiveDate}: MRP {money(price.mrpPaise)}, sells for {money(price.salePricePaise)}</li>)}</ul>}
          </div>)}</CardContent>
      </Card>}

    {section === 'days' && <SalesDays days={report.days} showMoney={showMoney} name={report.title} onMessage={setMessage} />}
    {section === 'bills' && <ScopedBills bills={report.bills} name={report.title} onMessage={setMessage} />}

    {section === 'packs' && <Card>
      <CardHeader><CardTitle>Combo packs with this book</CardTitle></CardHeader>
      <CardContent><ul className="grid gap-1 text-sm">{report.packs.map((pack) => <li key={pack.comboPackId} className="flex justify-between gap-3">
        <span>{pack.name}{!pack.active && <span className="text-muted-foreground"> · inactive</span>}</span><span className="tabular-nums">{money(pack.pricePaise)}</span>
      </li>)}</ul></CardContent>
    </Card>}
  </div>
}
