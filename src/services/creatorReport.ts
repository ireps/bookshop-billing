import type { LocalRepository } from '../db/localRepository'
import { rupees, toCsv } from '../domain/csv'
import { todayLocal } from '../domain/dates'
import { supplyPriceAtDate } from '../domain/pricing'
import { stockLedger } from '../domain/stockLedger'
import type { EntityEnvelope } from '../types/domain'
import { ReportService, type StatementRow } from './reports'

type Of<T extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: T }>

/** One of a partner's books: copies, money, and who gets paid for it. */
export interface CreatorBookRow {
  bookId: string; title: string; active: boolean
  /** 'creator': the partner made it; 'supplier': someone else made it and this partner supplies it. */
  role: 'creator' | 'supplier'; creatorName: string
  /** The price lines counted on this row. */
  supplyIds: string[]
  /** Other suppliers who are paid for some copies of this book (shown on the creator's page). */
  paidToOthers: string[]
  mrpPaise?: number; salePricePaise?: number
  received: number; sold: number; left: number
  netSalePaise: number; earningsPaise: number; storeSharePaise: number
}

/** One day's sales: bills, copies and money, with running totals. */
export interface SalesDay { date: string; bills: number; copies: number; netSalePaise: number; earningsPaise: number; salesToDatePaise: number; copiesToDate: number }

/** A bill with the books in question on it: only those books' copies and amount. */
export interface ScopedBill {
  billId: string; label: string; fairId: string; fairName: string; date: string; enteredAt: string; status: 'posted' | 'void'
  copies: number; returnedCopies: number; amountPaise: number; titles: string[]; bookIds: string[]
  /** The saved bill, for opening it. */
  record: Of<'SalesBill'>
}

export interface PartnerMoney { earningsPaise: number; chargesPaise: number; paidPaise: number; receivedPaise: number; balancePaise: number; statement: StatementRow[] }

export interface CreatorReport {
  partnerId: string; name: string; fairId?: string
  summary: { books: number; received: number; sold: number; left: number; netSalePaise: number; earningsPaise: number; paidPaise: number; balancePaise: number }
  books: CreatorBookRow[]; days: SalesDay[]; bills: ScopedBill[]; money: PartnerMoney
  /** Combo packs with one of these books in them. */
  packs: { comboPackId: string; name: string; active: boolean; titles: string[] }[]
}

export interface BookReport {
  bookId: string; title: string; active: boolean; creatorId: string; creatorName: string
  priceLines: { supplyId: string; supplierId: string; supplierName: string; active: boolean; mrpPaise: number; salePricePaise: number; fixedPaise?: number; history: { effectiveDate: string; mrpPaise: number; salePricePaise: number }[] }[]
  fairs: { fairId: string; fairName: string; status: 'active' | 'closed'; received: number; sold: number; left: number }[]
  totals: { received: number; sold: number; left: number; netSalePaise: number; earningsPaise: number; storeSharePaise: number }
  /** Who earned what from this book. */
  earnings: { partnerId: string; name: string; earningsPaise: number }[]
  days: SalesDay[]; bills: ScopedBill[]
  packs: { comboPackId: string; name: string; active: boolean; pricePaise: number }[]
}

const sum = <T>(list: T[], pick: (item: T) => number) => list.reduce((total, item) => total + pick(item), 0)
const billLabel = (bill: { billBookCode: string; billNumber: string }) => `${bill.billBookCode} · ${bill.billNumber}`

/**
 * Everything about one partner (or one book) from the saved records: their books with stock and money, sales day by day,
 * the bills with their books, and the money owed. Sales and stock follow the book's creator and its suppliers; money follows
 * whoever is paid (the supplier on the price line).
 */
export class CreatorReportService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }

  private async load() {
    const get = <T extends EntityEnvelope['type']>(type: T) => this.repository.getAll(type) as Promise<Of<T>[]>
    const [fairs, partners, books, supplies, bills, lines, returns, movements, ledger, packs] = await Promise.all([
      get('Fair'), get('Partner'), get('Book'), get('BookSupply'), get('SalesBill'), get('SalesLine'), get('SalesReturn'),
      get('InventoryMovement'), get('PartnerLedgerEntry'), get('ComboPack'),
    ])
    return {
      fairs, partners, books, supplies, bills, lines, returns, movements, ledger, packs,
      partnerName: (id: string) => partners.find((partner) => partner.id === id)?.name ?? 'Unknown partner',
      fairName: (id: string) => fairs.find((fair) => fair.id === id)?.name ?? 'Unknown fair',
    }
  }

  /** Sales by day, bills, and per-line totals for the sales lines picked out by `counts`. */
  private sales(data: Awaited<ReturnType<CreatorReportService['load']>>, counts: (line: Of<'SalesLine'>) => boolean, earns: (line: Of<'SalesLine'>) => boolean, fairId?: string) {
    const billById = new Map(data.bills.map((bill) => [bill.id, bill]))
    const bookTitle = new Map(data.books.map((book) => [book.id, book.title]))
    const lines = data.lines.filter((line) => counts(line) && billById.has(line.billId) && (!fairId || billById.get(line.billId)!.fairId === fairId))
    const lineById = new Map(lines.map((line) => [line.id, line]))
    const days = new Map<string, SalesDay>()
    const day = (date: string) => {
      let found = days.get(date)
      if (!found) { found = { date, bills: 0, copies: 0, netSalePaise: 0, earningsPaise: 0, salesToDatePaise: 0, copiesToDate: 0 }; days.set(date, found) }
      return found
    }
    const billMap = new Map<string, ScopedBill>()
    for (const line of lines) {
      const bill = billById.get(line.billId)!
      let scoped = billMap.get(bill.id)
      if (!scoped) {
        scoped = { billId: bill.id, label: billLabel(bill), fairId: bill.fairId, fairName: data.fairName(bill.fairId), date: bill.businessDate, enteredAt: bill.enteredAt, status: bill.status, copies: 0, returnedCopies: 0, amountPaise: 0, titles: [], bookIds: [], record: bill }
        billMap.set(bill.id, scoped)
        if (bill.status === 'posted') day(bill.businessDate).bills += 1
      }
      scoped.copies += line.quantity
      scoped.amountPaise += line.netSellingAmountPaise
      if (!scoped.bookIds.includes(line.bookId)) { scoped.bookIds.push(line.bookId); scoped.titles.push(bookTitle.get(line.bookId) ?? 'Unknown book') }
      if (bill.status !== 'posted') continue
      const target = day(bill.businessDate)
      target.copies += line.quantity
      target.netSalePaise += line.netSellingAmountPaise
      if (earns(line)) target.earningsPaise += line.partnerEarningsPaise
    }
    // Returns count on the day they were made, for bills that still stand.
    const returnedLines: { line: Of<'SalesLine'>; quantity: number; refundPaise: number; reversalPaise: number }[] = []
    for (const salesReturn of data.returns) {
      const bill = billById.get(salesReturn.billId)
      if (!bill || bill.status !== 'posted') continue
      for (const item of salesReturn.lines) {
        const line = lineById.get(item.salesLineId)
        if (!line) continue
        returnedLines.push({ line, quantity: item.quantity, refundPaise: item.refundPaise, reversalPaise: item.partnerEarningsReversalPaise })
        billMap.get(bill.id)!.returnedCopies += item.quantity
        const target = day(salesReturn.businessDate)
        target.copies -= item.quantity
        target.netSalePaise -= item.refundPaise
        if (earns(line)) target.earningsPaise -= item.partnerEarningsReversalPaise
      }
    }
    let salesToDate = 0, copiesToDate = 0
    const dayList = [...days.values()].sort((left, right) => left.date.localeCompare(right.date)).map((item) => {
      salesToDate += item.netSalePaise; copiesToDate += item.copies
      return { ...item, salesToDatePaise: salesToDate, copiesToDate }
    })
    const billList = [...billMap.values()].sort((left, right) => right.date.localeCompare(left.date) || right.enteredAt.localeCompare(left.enteredAt))
    const posted = lines.filter((line) => billById.get(line.billId)!.status === 'posted')
    return { days: dayList, bills: billList, posted, returnedLines }
  }

  async build(partnerId: string, fairId?: string): Promise<CreatorReport> {
    const data = await this.load()
    const bookById = new Map(data.books.map((book) => [book.id, book]))
    // A price line counts for the partner when they made the book or they are paid for it.
    const relevantSupply = (supply: Of<'BookSupply'>) => bookById.get(supply.bookId)?.creatorPartnerId === partnerId || supply.settlementPartnerId === partnerId
    const supplies = data.supplies.filter(relevantSupply)
    const supplyIds = new Set(supplies.map((supply) => supply.id))
    // A sale counts when the book is theirs now (its creator, or a price line paying them), or when it was paid to them,
    // so a book moved to another creator or supplier (usually a correction) shows its sales once, on the right page,
    // and what was already paid to someone still shows next to their earnings.
    const counts = (line: Of<'SalesLine'>) => supplyIds.has(line.bookSupplyId) || bookById.get(line.bookId)?.creatorPartnerId === partnerId || line.settlementPartnerId === partnerId
    const earns = (line: Of<'SalesLine'>) => line.settlementPartnerId === partnerId
    const { days, bills, posted, returnedLines } = this.sales(data, counts, earns, fairId)
    const bookIds = new Set([...data.books.filter((book) => book.creatorPartnerId === partnerId).map((book) => book.id), ...supplies.map((supply) => supply.bookId),
      ...posted.map((line) => line.bookId), ...returnedLines.map((item) => item.line.bookId)].filter((bookId) => bookById.has(bookId)))
    const stock = stockLedger(data.movements.filter((movement) => supplyIds.has(movement.bookSupplyId)), fairId).books
    const today = todayLocal()

    const rows: CreatorBookRow[] = [...bookIds].map((bookId) => {
      const book = bookById.get(bookId)!
      const role: CreatorBookRow['role'] = book.creatorPartnerId === partnerId ? 'creator' : 'supplier'
      const own = supplies.filter((supply) => supply.bookId === bookId && (role === 'creator' || supply.settlementPartnerId === partnerId))
      const ownIds = new Set(own.map((supply) => supply.id))
      const priced = own.find((supply) => supply.active && supply.settlementPartnerId === partnerId) ?? own.find((supply) => supply.active) ?? own[0]
      const price = priced ? supplyPriceAtDate(priced, today) : undefined
      // On a creator's page a book has all its counted sales; on a supplier's page, only the ones through their price lines
      // or paid to them.
      const mine = (line: Of<'SalesLine'>) => line.bookId === bookId && (role === 'creator' || ownIds.has(line.bookSupplyId) || earns(line))
      const bookLines = posted.filter(mine)
      const bookReturns = returnedLines.filter((item) => mine(item.line))
      const netSalePaise = sum(bookLines, (line) => line.netSellingAmountPaise) - sum(bookReturns, (item) => item.refundPaise)
      const earningsPaise = sum(bookLines.filter(earns), (line) => line.partnerEarningsPaise) - sum(bookReturns.filter((item) => earns(item.line)), (item) => item.reversalPaise)
      const allEarnings = sum(bookLines, (line) => line.partnerEarningsPaise) - sum(bookReturns, (item) => item.reversalPaise)
      const counted = [...ownIds].map((id) => stock.get(id))
      return {
        bookId, title: book.title, active: book.active, role, creatorName: data.partnerName(book.creatorPartnerId),
        supplyIds: [...ownIds],
        paidToOthers: role === 'creator' ? [...new Set(own.filter((supply) => supply.settlementPartnerId !== partnerId).map((supply) => data.partnerName(supply.settlementPartnerId)))] : [],
        mrpPaise: price?.mrpPaise, salePricePaise: price?.salePricePaise,
        received: sum(counted, (item) => item?.received ?? 0), sold: sum(counted, (item) => item?.sold ?? 0), left: sum(counted, (item) => item?.left ?? 0),
        netSalePaise, earningsPaise, storeSharePaise: netSalePaise - allEarnings,
      }
    }).sort((left, right) => (left.role === right.role ? 0 : left.role === 'creator' ? -1 : 1) || right.sold - left.sold || left.title.localeCompare(right.title))

    const entries = data.ledger.filter((entry) => entry.partnerId === partnerId && (!fairId || entry.fairId === fairId))
    const statement = await new ReportService(this.repository).partnerStatement(partnerId, fairId)
    const money: PartnerMoney = {
      earningsPaise: sum(entries.filter((entry) => entry.transactionType === 'sale-earnings' || entry.transactionType === 'sale-reversal'), (entry) => entry.signedAmountPaise),
      chargesPaise: 0 - sum(entries.filter((entry) => entry.transactionType === 'partner-charge'), (entry) => entry.signedAmountPaise) || 0,
      paidPaise: 0 - sum(entries.filter((entry) => entry.transactionType === 'settlement-paid'), (entry) => entry.signedAmountPaise),
      receivedPaise: sum(entries.filter((entry) => entry.transactionType === 'settlement-received'), (entry) => entry.signedAmountPaise),
      balancePaise: sum(entries, (entry) => entry.signedAmountPaise),
      statement: statement.rows,
    }
    const packs = data.packs.filter((pack) => pack.items.some((item) => supplyIds.has(item.bookSupplyId))).map((pack) => ({
      comboPackId: pack.id, name: pack.name, active: pack.active,
      titles: [...new Set(pack.items.filter((item) => supplyIds.has(item.bookSupplyId)).map((item) => bookById.get(data.supplies.find((supply) => supply.id === item.bookSupplyId)?.bookId ?? '')?.title ?? 'Unknown book'))],
    }))
    return {
      partnerId, name: data.partnerName(partnerId), fairId,
      summary: {
        books: rows.length, received: sum(rows, (row) => row.received), sold: sum(rows, (row) => row.sold), left: sum(rows, (row) => row.left),
        netSalePaise: sum(rows, (row) => row.netSalePaise), earningsPaise: money.earningsPaise, paidPaise: money.paidPaise, balancePaise: money.balancePaise,
      },
      books: rows, days, bills, money, packs,
    }
  }

  /** One book across all fairs: prices, stock per fair, who earned what, sales by day, bills and combo packs. */
  async book(bookId: string): Promise<BookReport> {
    const data = await this.load()
    const book = data.books.find((item) => item.id === bookId)
    if (!book) throw new Error('Book not found')
    const supplies = data.supplies.filter((supply) => supply.bookId === bookId)
    const supplyIds = new Set(supplies.map((supply) => supply.id))
    const counts = (line: Of<'SalesLine'>) => line.bookId === bookId || supplyIds.has(line.bookSupplyId)
    const { days, bills, posted, returnedLines } = this.sales(data, counts, () => true)
    const movements = data.movements.filter((movement) => supplyIds.has(movement.bookSupplyId))
    const fairs = data.fairs
      .filter((fair) => movements.some((movement) => movement.fairId === fair.id))
      .sort((left, right) => left.startDate.localeCompare(right.startDate) || left.name.localeCompare(right.name))
      .map((fair) => {
        const totals = [...stockLedger(movements, fair.id).books.values()]
        return { fairId: fair.id, fairName: fair.name, status: fair.status, received: sum(totals, (item) => item.received), sold: sum(totals, (item) => item.sold), left: sum(totals, (item) => item.left) }
      })
    const overall = [...stockLedger(movements).books.values()]
    const netSalePaise = sum(posted, (line) => line.netSellingAmountPaise) - sum(returnedLines, (item) => item.refundPaise)
    const earningsBy = new Map<string, number>()
    for (const line of posted) earningsBy.set(line.settlementPartnerId, (earningsBy.get(line.settlementPartnerId) ?? 0) + line.partnerEarningsPaise)
    for (const item of returnedLines) earningsBy.set(item.line.settlementPartnerId, (earningsBy.get(item.line.settlementPartnerId) ?? 0) - item.reversalPaise)
    const earningsPaise = sum([...earningsBy.values()], (value) => value)
    const today = todayLocal()
    return {
      bookId, title: book.title, active: book.active, creatorId: book.creatorPartnerId, creatorName: data.partnerName(book.creatorPartnerId),
      priceLines: supplies.map((supply) => {
        const price = supplyPriceAtDate(supply, today)
        return {
          supplyId: supply.id, supplierId: supply.settlementPartnerId, supplierName: data.partnerName(supply.settlementPartnerId), active: supply.active,
          mrpPaise: price.mrpPaise, salePricePaise: price.salePricePaise, fixedPaise: supply.partnerFixedPaise,
          history: [...(supply.priceHistory ?? [{ effectiveDate: supply.effectiveDate, mrpPaise: supply.mrpPaise, salePricePaise: supply.salePricePaise ?? supply.mrpPaise }])].sort((left, right) => right.effectiveDate.localeCompare(left.effectiveDate)),
        }
      }),
      fairs,
      totals: { received: sum(overall, (item) => item.received), sold: sum(overall, (item) => item.sold), left: sum(overall, (item) => item.left), netSalePaise, earningsPaise, storeSharePaise: netSalePaise - earningsPaise },
      earnings: [...earningsBy].map(([partnerId, value]) => ({ partnerId, name: data.partnerName(partnerId), earningsPaise: value })).sort((left, right) => right.earningsPaise - left.earningsPaise),
      days, bills,
      packs: data.packs.filter((pack) => pack.items.some((item) => supplyIds.has(item.bookSupplyId))).map((pack) => ({ comboPackId: pack.id, name: pack.name, active: pack.active, pricePaise: pack.pricePaise })),
    }
  }
}

export function creatorBooksCsv(rows: CreatorBookRow[], withMoney: boolean): string {
  return toCsv([
    ['Book', 'Creator', 'MRP (₹)', 'Sale price (₹)', 'Received', 'Sold', 'Left', 'Net sales (₹)', ...(withMoney ? ['Earnings (₹)', 'OnlyCartoons share (₹)'] : [])],
    ...rows.map((row) => [row.title, row.creatorName, row.mrpPaise === undefined ? '' : rupees(row.mrpPaise), row.salePricePaise === undefined ? '' : rupees(row.salePricePaise),
      row.received, row.sold, row.left, rupees(row.netSalePaise), ...(withMoney ? [rupees(row.earningsPaise), rupees(row.storeSharePaise)] : [])]),
  ])
}

export function salesDaysCsv(days: SalesDay[], withMoney: boolean): string {
  return toCsv([
    ['Date', 'Bills', 'Copies', 'Net sales (₹)', 'Net sales so far (₹)', 'Copies so far', ...(withMoney ? ['Earnings (₹)'] : [])],
    ...days.map((day) => [day.date, day.bills, day.copies, rupees(day.netSalePaise), rupees(day.salesToDatePaise), day.copiesToDate, ...(withMoney ? [rupees(day.earningsPaise)] : [])]),
  ])
}

export function scopedBillsCsv(bills: ScopedBill[]): string {
  return toCsv([
    ['Bill', 'Fair', 'Date', 'Status', 'Books', 'Copies', 'Returned', 'Amount (₹)'],
    ...bills.map((bill) => [bill.label, bill.fairName, bill.date, bill.status, bill.titles.join('; '), bill.copies, bill.returnedCopies, rupees(bill.amountPaise)]),
  ])
}
