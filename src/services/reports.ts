import type { LocalRepository } from '../db/localRepository'
import { rupees, toCsv } from '../domain/csv'
import { lowStockItems } from '../domain/stockAlerts'
import type { EntityEnvelope } from '../types/domain'
import { SettingsService } from './settings'
import { returnedBySalesLine, stockFromMovements } from './transactions'

type Of<T extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: T }>

export interface BookSoldRow { bookSupplyId: string; title: string; creatorName: string; supplierName: string; quantity: number; netSalePaise: number; partnerEarningsPaise: number }
export interface SalesDayRow { date: string; billCount: number; grossMrpPaise: number; netSalePaise: number; cashPaise: number; onlinePaise: number; refundsPaise: number; /** What customers didn't pay (store loss). */ shortPaise: number; /** What customers paid above the total (store gain). */ extraPaise: number }
export interface StockRow { bookSupplyId: string; title: string; supplierId: string; supplierName: string; quantity: number; threshold: number; low: boolean }
export interface StatementRow { date: string; fairName: string; description: string; amountPaise: number; balancePaise: number }
export interface PartnerStatement { partnerName: string; rows: StatementRow[]; balancePaise: number }
export interface FairCloseRow { bookSupplyId: string; title: string; supplierName: string; returned: number; carried: number; damaged: number; missing: number }
export interface FairCloseSummary {
  closeId: string; fairName: string; nextFairName: string | null; date: string; reason: string
  rows: FairCloseRow[]
  totals: { returned: number; carried: number; damaged: number; missing: number }
  sales: { billCount: number; booksSold: number; netSalePaise: number }
}
export interface HomeFair {
  fair: Of<'Fair'>
  billsToday: number
  booksToday: number
  lowStock: Array<{ bookSupplyId: string; title: string; supplierName: string; quantity: number; threshold: number }>
}

const byText = (pick: (row: { title: string }) => string) => (left: { title: string }, right: { title: string }) => pick(left).localeCompare(pick(right))

/** Read-only reports for the owner. Each call reads the records it needs once and works in memory with maps. */
export class ReportService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }

  private async load() {
    const get = <T extends EntityEnvelope['type']>(type: T) => this.repository.getAll(type) as Promise<Of<T>[]>
    const [fairs, partners, books, supplies, bills, lines, payments, returns, movements] = await Promise.all([
      get('Fair'), get('Partner'), get('Book'), get('BookSupply'), get('SalesBill'), get('SalesLine'), get('Payment'), get('SalesReturn'), get('InventoryMovement'),
    ])
    const supplyById = new Map(supplies.map((supply) => [supply.id, supply]))
    const bookById = new Map(books.map((book) => [book.id, book]))
    const partnerName = (id: string | undefined) => partners.find((partner) => partner.id === id)?.name ?? 'Unknown partner'
    const fairName = (id: string | undefined) => fairs.find((fair) => fair.id === id)?.name ?? 'Unknown fair'
    const supplyTitle = (supplyId: string) => bookById.get(supplyById.get(supplyId)?.bookId ?? '')?.title ?? 'Unknown book'
    return { fairs, partners, books, supplies, bills, lines, payments, returns, movements, supplyById, bookById, partnerName, fairName, supplyTitle }
  }

  async booksSold(fairId?: string): Promise<BookSoldRow[]> {
    const data = await this.load()
    const posted = new Set(data.bills.filter((bill) => bill.status === 'posted' && (!fairId || bill.fairId === fairId)).map((bill) => bill.id))
    const returnedLines = data.returns.filter((item) => posted.has(item.billId)).flatMap((item) => item.lines)
    const rows = new Map<string, BookSoldRow>()
    const row = (supplyId: string) => {
      let existing = rows.get(supplyId)
      if (!existing) {
        const supply = data.supplyById.get(supplyId)
        const book = data.bookById.get(supply?.bookId ?? '')
        existing = {
          bookSupplyId: supplyId, title: book?.title ?? 'Unknown book', creatorName: data.partnerName(book?.creatorPartnerId),
          supplierName: data.partnerName(supply?.settlementPartnerId), quantity: 0, netSalePaise: 0, partnerEarningsPaise: 0,
        }
        rows.set(supplyId, existing)
      }
      return existing
    }
    for (const line of data.lines) {
      if (!posted.has(line.billId)) continue
      const target = row(line.bookSupplyId)
      target.quantity += line.quantity
      target.netSalePaise += line.netSellingAmountPaise
      target.partnerEarningsPaise += line.partnerEarningsPaise
    }
    for (const line of returnedLines) {
      const target = row(line.bookSupplyId)
      target.quantity -= line.quantity
      target.netSalePaise -= line.refundPaise
      target.partnerEarningsPaise -= line.partnerEarningsReversalPaise
    }
    return [...rows.values()].filter((item) => item.quantity !== 0)
      .sort((left, right) => right.quantity - left.quantity || left.title.localeCompare(right.title))
  }

  async salesByDay(fairId?: string): Promise<SalesDayRow[]> {
    const data = await this.load()
    const days = new Map<string, SalesDayRow>()
    const day = (date: string) => {
      let existing = days.get(date)
      if (!existing) {
        existing = { date, billCount: 0, grossMrpPaise: 0, netSalePaise: 0, cashPaise: 0, onlinePaise: 0, refundsPaise: 0, shortPaise: 0, extraPaise: 0 }
        days.set(date, existing)
      }
      return existing
    }
    const posted = new Map(data.bills.filter((bill) => bill.status === 'posted' && (!fairId || bill.fairId === fairId)).map((bill) => [bill.id, bill]))
    for (const bill of posted.values()) {
      const target = day(bill.businessDate)
      target.billCount += 1
      target.grossMrpPaise += bill.grossMrpPaise
      target.netSalePaise += bill.netSalePaise
      target.shortPaise += bill.shortPaidPaise ?? 0
      target.extraPaise += bill.overPaidPaise ?? 0
    }
    for (const payment of data.payments) {
      const bill = posted.get(payment.billId)
      if (!bill) continue
      const target = day(bill.businessDate)
      if (payment.paymentMode === 'cash' || payment.paymentMode === 'split-cash') target.cashPaise += payment.amountPaise
      else target.onlinePaise += payment.amountPaise
    }
    // Refunds count on the day the money went back.
    for (const item of data.returns) if (posted.has(item.billId)) day(item.businessDate).refundsPaise += item.refundPaise
    return [...days.values()].sort((left, right) => left.date.localeCompare(right.date))
  }

  async stockReport(fairId?: string): Promise<StockRow[]> {
    const [data, settings] = await Promise.all([this.load(), new SettingsService(this.repository).get()])
    const stock = stockFromMovements(data.movements, fairId)
    return Object.entries(stock).map(([supplyId, quantity]) => {
      const supply = data.supplyById.get(supplyId)
      const threshold = supply?.lowStockThreshold ?? settings.lowStockThreshold
      return {
        bookSupplyId: supplyId, title: data.supplyTitle(supplyId), supplierId: supply?.settlementPartnerId ?? '',
        supplierName: data.partnerName(supply?.settlementPartnerId), quantity, threshold,
        // Like Home: only books still on sale (supply and book active) raise an alert.
        low: Boolean(supply?.active) && data.bookById.get(supply?.bookId ?? '')?.active !== false && quantity <= threshold,
      }
    }).sort(byText((row) => row.title))
  }

  async partnerStatement(partnerId: string, fairId?: string): Promise<PartnerStatement> {
    const [data, entries, settlements, expenses] = await Promise.all([
      this.load(),
      this.repository.getAll('PartnerLedgerEntry') as Promise<Of<'PartnerLedgerEntry'>[]>,
      this.repository.getAll('PartnerSettlement') as Promise<Of<'PartnerSettlement'>[]>,
      this.repository.getAll('Expense') as Promise<Of<'Expense'>[]>,
    ])
    // Looked up by id: a fair can have thousands of bills.
    const billById = new Map(data.bills.map((bill) => [bill.id, bill]))
    const billLabel = (billId: string) => {
      const bill = billById.get(billId)
      return bill ? `bill ${bill.billBookCode} · ${bill.billNumber}` : 'unknown bill'
    }
    const lineById = new Map(data.lines.map((line) => [line.id, line]))
    const linesByBill = new Map<string, typeof data.lines>()
    for (const line of data.lines) linesByBill.set(line.billId, [...(linesByBill.get(line.billId) ?? []), line])
    const returnById = new Map(data.returns.map((item) => [item.id, item]))
    const settlementById = new Map(settlements.map((item) => [item.id, item]))
    const expenseById = new Map(expenses.map((item) => [item.id, item]))
    // A bill has one earnings entry per line; match each to an unused line of the same amount for the book title.
    const used = new Set<string>()
    const describe = (entry: Of<'PartnerLedgerEntry'>) => {
      if (entry.sourceType === 'SalesBill') {
        const line = (linesByBill.get(entry.sourceId) ?? []).find((item) => item.settlementPartnerId === partnerId
          && item.partnerEarningsPaise === entry.signedAmountPaise && !used.has(item.id))
        if (!line) return `Sale (${billLabel(entry.sourceId)})`
        used.add(line.id)
        return `Sale: ${data.supplyTitle(line.bookSupplyId)} × ${line.quantity} (${billLabel(entry.sourceId)})`
      }
      if (entry.sourceType === 'SalesBillVoid') return `Void of ${billLabel(entry.sourceId)}`
      if (entry.sourceType === 'SalesReturn') {
        const salesReturn = returnById.get(entry.sourceId)
        const returned = salesReturn?.lines.find((item) => item.partnerEarningsReversalPaise === -entry.signedAmountPaise
          && lineById.get(item.salesLineId)?.settlementPartnerId === partnerId && !used.has(`${entry.sourceId}:${item.salesLineId}`))
        if (!salesReturn || !returned) return 'Return'
        used.add(`${entry.sourceId}:${returned.salesLineId}`)
        return `Return: ${data.supplyTitle(returned.bookSupplyId)} × ${returned.quantity} (${billLabel(salesReturn.billId)})`
      }
      if (entry.sourceType === 'PartnerSettlement') {
        const settlement = settlementById.get(entry.sourceId)
        if (!settlement) return entry.transactionType === 'settlement-received' ? 'Received from partner' : 'Paid to partner'
        const reference = settlement.reference ? `, ${settlement.reference}` : ''
        return `${settlement.direction === 'received-from-partner' ? 'Received from partner' : 'Paid to partner'} (${settlement.paymentMode}${reference})`
      }
      if (entry.sourceType === 'Expense') {
        const expense = expenseById.get(entry.sourceId)
        return expense ? `Charge: ${expense.category}${expense.reason ? ` – ${expense.reason}` : ''}` : 'Charge'
      }
      return entry.transactionType
    }
    let balancePaise = 0
    const rows = entries
      .filter((entry) => entry.partnerId === partnerId && (!fairId || entry.fairId === fairId))
      .sort((left, right) => left.businessDate.localeCompare(right.businessDate) || left.updatedAt.localeCompare(right.updatedAt) || left.id.localeCompare(right.id))
      .map((entry) => {
        balancePaise += entry.signedAmountPaise
        return { date: entry.businessDate, fairName: data.fairName(entry.fairId), description: describe(entry), amountPaise: entry.signedAmountPaise, balancePaise }
      })
    return { partnerName: data.partnerName(partnerId), rows, balancePaise }
  }

  async fairCloseSummary(closeId: string): Promise<FairCloseSummary> {
    const [data, closings] = await Promise.all([this.load(), this.repository.getAll('FairClosing') as Promise<Of<'FairClosing'>[]>])
    const close = closings.find((item) => item.id === closeId)
    if (!close) throw new Error('Fair close not found')
    const rows = new Map<string, FairCloseRow>()
    for (const movement of data.movements) {
      // Older closes used the fair's id as the source; the next fair's incoming carry is not part of this fair's count.
      if (movement.sourceType !== 'FairClose' || (movement.sourceId !== close.id && movement.sourceId !== close.fairId) || movement.fairId !== close.fairId) continue
      let row = rows.get(movement.bookSupplyId)
      if (!row) {
        const supply = data.supplyById.get(movement.bookSupplyId)
        row = { bookSupplyId: movement.bookSupplyId, title: data.supplyTitle(movement.bookSupplyId), supplierName: data.partnerName(supply?.settlementPartnerId), returned: 0, carried: 0, damaged: 0, missing: 0 }
        rows.set(movement.bookSupplyId, row)
      }
      const copies = -movement.quantityDelta
      if (movement.movementType === 'return') row.returned += copies
      else if (movement.movementType === 'damage') row.damaged += copies
      else if (movement.movementType === 'adjustment') row.missing += copies
      else if (movement.movementType === 'carry-forward') row.carried += copies
    }
    const list = [...rows.values()].sort(byText((row) => row.title))
    const totals = list.reduce((sum, row) => ({
      returned: sum.returned + row.returned, carried: sum.carried + row.carried, damaged: sum.damaged + row.damaged, missing: sum.missing + row.missing,
    }), { returned: 0, carried: 0, damaged: 0, missing: 0 })
    const posted = new Set(data.bills.filter((bill) => bill.status === 'posted' && bill.fairId === close.fairId).map((bill) => bill.id))
    const fairReturns = data.returns.filter((item) => posted.has(item.billId))
    const returnedCopies = Object.values(returnedBySalesLine(fairReturns)).reduce((sum, quantity) => sum + quantity, 0)
    const fairLines = data.lines.filter((line) => posted.has(line.billId))
    return {
      closeId: close.id, fairName: data.fairName(close.fairId), nextFairName: close.nextFairId ? data.fairName(close.nextFairId) : null,
      date: close.businessDate, reason: close.reason, rows: list, totals,
      sales: {
        billCount: posted.size,
        booksSold: fairLines.reduce((sum, line) => sum + line.quantity, 0) - returnedCopies,
        netSalePaise: data.bills.filter((bill) => posted.has(bill.id)).reduce((sum, bill) => sum + bill.netSalePaise, 0)
          - fairReturns.reduce((sum, item) => sum + item.refundPaise, 0)
          - data.bills.filter((bill) => posted.has(bill.id)).reduce((sum, bill) => sum + (bill.shortPaidPaise ?? 0) - (bill.overPaidPaise ?? 0), 0),
      },
    }
  }

  /** For Home: each active fair's bills and books today, and its low-stock books. */
  async homeSnapshot(today: string): Promise<HomeFair[]> {
    const [data, settings] = await Promise.all([this.load(), new SettingsService(this.repository).get()])
    const sellable = data.supplies.filter((supply) => data.bookById.get(supply.bookId)?.active !== false)
    return data.fairs.filter((fair) => fair.status === 'active').sort((left, right) => left.name.localeCompare(right.name)).map((fair) => {
      const todays = new Set(data.bills.filter((bill) => bill.fairId === fair.id && bill.status === 'posted' && bill.businessDate === today).map((bill) => bill.id))
      const lowStock = lowStockItems(stockFromMovements(data.movements, fair.id), sellable, settings.lowStockThreshold)
        .map((item) => ({
          bookSupplyId: item.supply.id, title: data.supplyTitle(item.supply.id), supplierName: data.partnerName(item.supply.settlementPartnerId),
          quantity: item.quantity, threshold: item.threshold,
        }))
        .sort((left, right) => left.quantity - right.quantity || left.title.localeCompare(right.title))
      // Copies from today's bills that have come back are not "sold today".
      const returnedToday = Object.values(returnedBySalesLine(data.returns.filter((item) => todays.has(item.billId)))).reduce((sum, quantity) => sum + quantity, 0)
      return {
        fair,
        billsToday: todays.size,
        booksToday: data.lines.filter((line) => todays.has(line.billId)).reduce((sum, line) => sum + line.quantity, 0) - returnedToday,
        lowStock,
      }
    })
  }
}

function paymentModeOf(payments: Of<'Payment'>[]) {
  const cash = payments.some((payment) => payment.paymentMode === 'cash' || payment.paymentMode === 'split-cash')
  const online = payments.some((payment) => payment.paymentMode === 'online' || payment.paymentMode === 'split-online')
  return cash && online ? 'split' : online ? 'online' : cash ? 'cash' : ''
}

/** Every bill (posted and void) as CSV, money in rupees. */
export async function billsCsv(repository: LocalRepository, fairId?: string): Promise<string> {
  const [fairs, bills, payments, returns] = await Promise.all([
    repository.getAll('Fair') as Promise<Of<'Fair'>[]>,
    repository.getAll('SalesBill') as Promise<Of<'SalesBill'>[]>,
    repository.getAll('Payment') as Promise<Of<'Payment'>[]>,
    repository.getAll('SalesReturn') as Promise<Of<'SalesReturn'>[]>,
  ])
  const fairName = new Map(fairs.map((fair) => [fair.id, fair.name]))
  const rows = bills.filter((bill) => !fairId || bill.fairId === fairId)
    .sort((left, right) => left.businessDate.localeCompare(right.businessDate) || left.billBookCode.localeCompare(right.billBookCode)
      || left.billNumber.localeCompare(right.billNumber, undefined, { numeric: true }))
    .map((bill) => [
      fairName.get(bill.fairId) ?? 'Unknown fair', bill.billBookCode, bill.billNumber, bill.businessDate,
      paymentModeOf(payments.filter((payment) => payment.billId === bill.id)),
      rupees(bill.grossMrpPaise), rupees(bill.netSalePaise),
      rupees(returns.filter((item) => item.billId === bill.id).reduce((sum, item) => sum + item.refundPaise, 0)), bill.status,
    ])
  return toCsv([['Fair', 'Bill book', 'Bill number', 'Date', 'Payment mode', 'Gross MRP (₹)', 'Net sale (₹)', 'Refunds (₹)', 'Status'], ...rows])
}

export function partnerStatementCsv(statement: PartnerStatement): string {
  return toCsv([
    ['Date', 'Fair', 'Description', 'Amount (₹)', 'Balance (₹)'],
    ...statement.rows.map((row) => [row.date, row.fairName, row.description, rupees(row.amountPaise), rupees(row.balancePaise)]),
  ])
}

export function booksSoldCsv(rows: BookSoldRow[]): string {
  return toCsv([
    ['Book', 'Creator', 'Supplied by', 'Copies sold', 'Net sales (₹)', 'Partner earnings (₹)'],
    ...rows.map((row) => [row.title, row.creatorName, row.supplierName, row.quantity, rupees(row.netSalePaise), rupees(row.partnerEarningsPaise)]),
  ])
}

export function salesByDayCsv(rows: SalesDayRow[]): string {
  return toCsv([
    ['Date', 'Bills', 'Gross MRP (₹)', 'Billed (₹)', 'Cash (₹)', 'Online (₹)', 'Paid short (₹)', 'Paid extra (₹)', 'Refunds (₹)', 'Net after refunds (₹)'],
    ...rows.map((row) => [row.date, row.billCount, rupees(row.grossMrpPaise), rupees(row.netSalePaise), rupees(row.cashPaise), rupees(row.onlinePaise), rupees(row.shortPaise), rupees(row.extraPaise), rupees(row.refundsPaise), rupees(row.netSalePaise - row.refundsPaise - row.shortPaise + row.extraPaise)]),
  ])
}

export function stockCsv(rows: StockRow[]): string {
  return toCsv([
    ['Book', 'Supplied by', 'In stock', 'Alert at', 'Low stock'],
    ...rows.map((row) => [row.title, row.supplierName, row.quantity, row.threshold, row.low ? 'yes' : 'no']),
  ])
}
