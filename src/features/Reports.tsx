import { useEffect, useMemo, useState } from 'react'
import { LocalRepository } from '../db/localRepository'
import {
  ReportService, billsCsv, booksSoldCsv, partnerStatementCsv, salesByDayCsv, stockCsv,
  type BookSoldRow, type FairCloseSummary, type PartnerStatement, type SalesDayRow, type StockRow,
} from '../services/reports'
import { deliverBackup } from '../services/backup'
import { sortByName } from '../domain/alphabetFilter'
import { todayLocal } from '../domain/dates'
import type { EntityEnvelope } from '../types/domain'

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
const REPORTS: [Report, string][] = [['books', 'Books sold'], ['days', 'Sales by day'], ['stock', 'Stock'], ['partner', 'Partner statement'], ['close', 'Fair close summary']]

export default function Reports({ fairId, onMessage, onError }: Props) {
  const repository = useMemo(() => new LocalRepository(), [])
  const service = useMemo(() => new ReportService(repository), [repository])
  const [report, setReport] = useState<Report>('books')
  const [partners, setPartners] = useState<Partner[]>([])
  const [fairs, setFairs] = useState<Fair[]>([])
  const [closings, setClosings] = useState<FairClosing[]>([])
  const [partnerId, setPartnerId] = useState('')
  const [closeId, setCloseId] = useState('')
  const [booksSold, setBooksSold] = useState<BookSoldRow[]>()
  const [days, setDays] = useState<SalesDayRow[]>()
  const [stock, setStock] = useState<StockRow[]>()
  const [statement, setStatement] = useState<PartnerStatement>()
  const [closeSummary, setCloseSummary] = useState<FairCloseSummary>()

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
  }, [repository])

  const fair = fairId || undefined
  const shownClosings = closings.filter((close) => !fair || close.fairId === fair)
  const chosenCloseId = shownClosings.some((close) => close.id === closeId) ? closeId : shownClosings[0]?.id ?? ''

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      if (report === 'books') { const rows = await service.booksSold(fair); if (!cancelled) setBooksSold(rows) }
      if (report === 'days') { const rows = await service.salesByDay(fair); if (!cancelled) setDays(rows) }
      if (report === 'stock') { const rows = await service.stockReport(fair); if (!cancelled) setStock(rows) }
      if (report === 'partner') {
        const next = partnerId ? await service.partnerStatement(partnerId, fair) : undefined
        if (!cancelled) setStatement(next)
      }
      if (report === 'close') {
        const next = chosenCloseId ? await service.fairCloseSummary(chosenCloseId) : undefined
        if (!cancelled) setCloseSummary(next)
      }
    }
    load().catch((caught) => onError(caught instanceof Error ? caught.message : 'Report could not be loaded'))
    return () => { cancelled = true }
  }, [service, report, fair, partnerId, chosenCloseId, onError])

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

  return <section className="reports">
    <div className="segmented report-picker no-print">
      {REPORTS.map(([key, label]) => <button key={key} className={report === key ? 'active' : ''} onClick={() => setReport(key)}>{label}</button>)}
    </div>
    <p className="hint no-print">{fair ? `For ${fairName(fair)}.` : 'For all fairs.'} Choose a fair at the top to narrow the report. CSV files show money in rupees.</p>
    <div className="report-actions no-print">
      {report !== 'close' && <button className="secondary" disabled={report === 'partner' && !statement} onClick={downloadCurrent}>Download CSV</button>}
      <button className="secondary" onClick={() => void billsCsv(repository, fair).then((csv) => download(csv, 'bills'))}>Download all bills (CSV)</button>
    </div>

    {report === 'books' && <table className="report-table" aria-label="Books sold">
      <thead><tr><th>Book</th><th>Creator</th><th>Supplied by</th><th>Copies</th><th>Net sales</th><th>Partner earnings</th></tr></thead>
      <tbody>{booksSold?.map((row) => <tr key={row.bookSupplyId}><td>{row.title}</td><td>{row.creatorName}</td><td>{row.supplierName}</td><td>{row.quantity}</td><td>{money(row.netSalePaise)}</td><td>{money(row.partnerEarningsPaise)}</td></tr>)}</tbody>
      {booksSold?.length === 0 && <caption>No books sold yet.</caption>}
    </table>}

    {report === 'days' && <table className="report-table" aria-label="Sales by day">
      <thead><tr><th>Date</th><th>Bills</th><th>Gross MRP</th><th>Net sales</th><th>Cash</th><th>Online</th><th>Refunds</th></tr></thead>
      <tbody>{days?.map((row) => <tr key={row.date}><td>{row.date}</td><td>{row.billCount}</td><td>{money(row.grossMrpPaise)}</td><td>{money(row.netSalePaise)}</td><td>{money(row.cashPaise)}</td><td>{money(row.onlinePaise)}</td><td>{row.refundsPaise ? money(row.refundsPaise) : ''}</td></tr>)}</tbody>
      {days?.length === 0 && <caption>No sales yet.</caption>}
    </table>}

    {report === 'stock' && <>
      <table className="report-table" aria-label="Stock">
        <thead><tr><th>Book</th><th>Supplied by</th><th>In stock</th><th>Alert at</th><th></th></tr></thead>
        <tbody>{stock?.map((row) => <tr key={row.bookSupplyId} className={row.low ? 'low-stock' : ''}><td>{row.title}</td><td>{row.supplierName}</td><td>{row.quantity}</td><td>{row.threshold}</td><td>{row.low ? 'Low' : ''}</td></tr>)}</tbody>
        {stock?.length === 0 && <caption>No stock received yet.</caption>}
      </table>
      {reorder.length > 0 && <div className="list-panel"><h3>Reorder list</h3>
        {reorder.map((supplierId) => <div key={supplierId} className="reorder-group"><strong>{partnerName(supplierId)}</strong>
          <ul>{lowRows.filter((row) => row.supplierId === supplierId).map((row) => <li key={row.bookSupplyId}>{row.title}: {row.quantity} left</li>)}</ul>
        </div>)}
      </div>}
    </>}

    {report === 'partner' && <>
      <label className="no-print">Partner<select value={partnerId} onChange={(event) => setPartnerId(event.target.value)}>
        <option value="">Choose a partner</option>
        {sortByName(partners, (partner) => partner.name).map((partner) => <option key={partner.id} value={partner.id}>{partner.name}</option>)}
      </select></label>
      {statement && <table className="report-table" aria-label="Partner statement">
        <thead><tr><th>Date</th><th>Fair</th><th>What</th><th>Amount</th><th>Balance</th></tr></thead>
        <tbody>{statement.rows.map((row, index) => <tr key={index}><td>{row.date}</td><td>{row.fairName}</td><td>{row.description}</td><td>{money(row.amountPaise)}</td><td>{money(row.balancePaise)}</td></tr>)}</tbody>
        <tfoot><tr><td colSpan={4}>{statement.balancePaise >= 0 ? `OnlyCartoons owes ${statement.partnerName}` : `${statement.partnerName} owes OnlyCartoons`}</td><td>{money(Math.abs(statement.balancePaise))}</td></tr></tfoot>
      </table>}
    </>}

    {report === 'close' && <>
      {shownClosings.length === 0 ? <p>No fair has been closed yet.</p> : <div className="report-actions no-print">
        <label>Fair closing<select value={chosenCloseId} onChange={(event) => setCloseId(event.target.value)}>
          {shownClosings.map((close) => <option key={close.id} value={close.id}>{fairName(close.fairId)} · {close.businessDate}</option>)}
        </select></label>
        <button className="primary" disabled={!closeSummary} onClick={() => window.print()}>Print</button>
      </div>}
      {closeSummary && <article className="printable fair-close-print">
        <h2>Fair close: {closeSummary.fairName}</h2>
        <p>Closed {closeSummary.date}{closeSummary.nextFairName ? ` · stock carried to ${closeSummary.nextFairName}` : ''} · {closeSummary.reason}</p>
        <p>{plural(closeSummary.sales.billCount, 'bill', 'bills')} · {plural(closeSummary.sales.booksSold, 'book', 'books')} sold · net sales {money(closeSummary.sales.netSalePaise)}</p>
        <table className="report-table" aria-label="Fair close summary">
          <thead><tr><th>Book</th><th>Supplied by</th><th>Returned</th><th>Carried</th><th>Damaged</th><th>Missing</th></tr></thead>
          <tbody>{closeSummary.rows.map((row) => <tr key={row.bookSupplyId}><td>{row.title}</td><td>{row.supplierName}</td><td>{row.returned}</td><td>{row.carried}</td><td>{row.damaged}</td><td>{row.missing}</td></tr>)}</tbody>
          <tfoot><tr><td colSpan={2}>Total</td><td>{closeSummary.totals.returned}</td><td>{closeSummary.totals.carried}</td><td>{closeSummary.totals.damaged}</td><td>{closeSummary.totals.missing}</td></tr></tfoot>
        </table>
        <p className="signature-line">Checked by: ____________________ Date: __________</p>
      </article>}
    </>}
  </section>
}
