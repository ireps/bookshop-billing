import type { LocalRepository } from '../db/localRepository'
import { rupees, toCsv } from '../domain/csv'
import { isCashPayment } from '../domain/cashCheck'
import type { EntityEnvelope } from '../types/domain'

type Of<T extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: T }>

/** From MRP to net sales, and from net sales to OnlyCartoons' result. */
export interface SalesOverview {
  billCount: number; voidCount: number; copies: number
  grossMrpPaise: number; discountPaise: number; billedPaise: number; refundsPaise: number; netSalePaise: number
  shortPaidPaise: number; overPaidPaise: number; collectedPaise: number
  partnerEarningsPaise: number; storeSharePaise: number; expensesPaise: number; resultPaise: number
}

export interface CashCheckFigures {
  expectedCashPaise: number; countedCashPaise: number; cashDifferencePaise: number
  expectedOnlinePaise?: number; countedOnlinePaise?: number; onlineDifferencePaise?: number
}

/** One day's sales and money in and out (all fairs chosen: every fair's that day). */
export interface CollectionDay {
  date: string; billCount: number; copies: number; returnedCopies: number
  salesPaise: number; cashPaise: number; onlinePaise: number; refundsPaise: number; shortPaise: number; /** Paid above bill totals (the store keeps it). */ extraPaise: number
  expensesPaise: number; partnersInPaise: number; partnersOutPaise: number
  /** The day's saved cash checks added up; null when none was done. */
  cashCheck: CashCheckFigures | null
  /** Running totals from the first day to this one: net sales (less refunds), cash and online from bills. */
  salesToDatePaise: number; cashToDatePaise: number; onlineToDatePaise: number
}

export interface CollectionTotals {
  cashPaise: number; onlinePaise: number; refundsCashPaise: number; refundsOnlinePaise: number
  expensesCashPaise: number; expensesOnlinePaise: number
  /** Expenses members paid from their own money: not shop cash or online; they get it back from the pool. */
  memberPaidExpensesPaise: number
  partnersInCashPaise: number; partnersInOnlinePaise: number; partnersOutCashPaise: number; partnersOutOnlinePaise: number
  netCashPaise: number; netOnlinePaise: number; cashDifferencePaise: number; onlineDifferencePaise: number; checkedDays: number
}

export interface PartnerShareRow {
  partnerId: string; name: string; member: boolean; copies: number
  netSalePaise: number; storeSharePaise: number; earningsPaise: number
  chargesPaise: number; paidPaise: number; receivedPaise: number; balancePaise: number
}

export interface BookShareRow {
  bookSupplyId: string; bookId?: string; supplierId?: string; title: string; supplierName: string; quantity: number; inPacks: number
  netSalePaise: number; storeSharePaise: number; partnerEarningsPaise: number
}

export interface PackRow { comboPackId: string; name: string; bills: number; packsSold: number; netSalePaise: number; storeSharePaise: number; partnerEarningsPaise: number }

export interface FinanceReport {
  sales: SalesOverview; days: CollectionDay[]; collections: CollectionTotals
  partners: PartnerShareRow[]; books: BookShareRow[]; packs: PackRow[]
}

const sum = <T>(list: T[], pick: (item: T) => number) => list.reduce((total, item) => total + pick(item), 0)

/** Finance reports for one fair, or all fairs. Reads every record once and works in memory. */
export class FinanceReportService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }

  async build(fairId?: string): Promise<FinanceReport> {
    const get = <T extends EntityEnvelope['type']>(type: T) => this.repository.getAll(type) as Promise<Of<T>[]>
    const [partners, books, supplies, bills, lines, payments, returns, expenses, settlements, ledger, closings] = await Promise.all([
      get('Partner'), get('Book'), get('BookSupply'), get('SalesBill'), get('SalesLine'), get('Payment'), get('SalesReturn'),
      get('Expense'), get('PartnerSettlement'), get('PartnerLedgerEntry'), get('DailyClosing'),
    ])
    const inFair = <T extends { fairId: string }>(item: T) => !fairId || item.fairId === fairId
    const fairBills = bills.filter(inFair)
    const posted = fairBills.filter((bill) => bill.status === 'posted')
    const postedById = new Map(posted.map((bill) => [bill.id, bill]))
    const postedLines = lines.filter((line) => postedById.has(line.billId))
    const lineById = new Map(postedLines.map((line) => [line.id, line]))
    const postedReturns = returns.filter((item) => postedById.has(item.billId))
    const returnedLines = postedReturns.flatMap((item) => item.lines)
    // Money paid back counts where and when it was paid (as the daily cash check counts it), whichever fair sold the bill.
    const postedAnywhere = new Set(bills.filter((bill) => bill.status === 'posted').map((bill) => bill.id))
    const refundsPaidHere = returns.filter((item) => inFair(item) && postedAnywhere.has(item.billId))
    const fairExpenses = expenses.filter(inFair)
    const fairSettlements = settlements.filter(inFair)

    // Sales overview
    const grossMrpPaise = sum(posted, (bill) => bill.grossMrpPaise)
    const billedPaise = sum(posted, (bill) => bill.netSalePaise)
    const refundsPaise = sum(postedReturns, (item) => item.refundPaise)
    const netSalePaise = billedPaise - refundsPaise
    const shortPaidPaise = sum(posted, (bill) => bill.shortPaidPaise ?? 0)
    const overPaidPaise = sum(posted, (bill) => bill.overPaidPaise ?? 0)
    const partnerEarningsPaise = sum(postedLines, (line) => line.partnerEarningsPaise) - sum(returnedLines, (line) => line.partnerEarningsReversalPaise)
    const storeSharePaise = netSalePaise - partnerEarningsPaise
    const expensesPaise = sum(fairExpenses.filter((expense) => expense.chargeType === 'overhead'), (expense) => expense.amountPaise)
    const sales: SalesOverview = {
      billCount: posted.length, voidCount: fairBills.length - posted.length,
      copies: sum(postedLines, (line) => line.quantity) - sum(returnedLines, (line) => line.quantity),
      grossMrpPaise, discountPaise: grossMrpPaise - billedPaise, billedPaise, refundsPaise, netSalePaise,
      shortPaidPaise, overPaidPaise, collectedPaise: netSalePaise - shortPaidPaise + overPaidPaise,
      partnerEarningsPaise, storeSharePaise, expensesPaise, resultPaise: storeSharePaise - expensesPaise - shortPaidPaise + overPaidPaise,
    }

    // Collections, day by day
    const days = new Map<string, CollectionDay>()
    const day = (date: string) => {
      let found = days.get(date)
      if (!found) {
        found = { date, billCount: 0, copies: 0, returnedCopies: 0, salesPaise: 0, cashPaise: 0, onlinePaise: 0, refundsPaise: 0, shortPaise: 0, extraPaise: 0, expensesPaise: 0, partnersInPaise: 0, partnersOutPaise: 0, cashCheck: null, salesToDatePaise: 0, cashToDatePaise: 0, onlineToDatePaise: 0 }
        days.set(date, found)
      }
      return found
    }
    for (const bill of posted) {
      const target = day(bill.businessDate)
      target.billCount += 1
      target.salesPaise += bill.netSalePaise
      target.shortPaise += bill.shortPaidPaise ?? 0
      target.extraPaise += bill.overPaidPaise ?? 0
    }
    for (const line of postedLines) day(postedById.get(line.billId)!.businessDate).copies += line.quantity
    const fairPayments = payments.filter((payment) => postedById.has(payment.billId))
    for (const payment of fairPayments) {
      const target = day(postedById.get(payment.billId)!.businessDate)
      if (isCashPayment(payment)) target.cashPaise += payment.amountPaise
      else target.onlinePaise += payment.amountPaise
    }
    for (const item of refundsPaidHere) {
      const target = day(item.businessDate)
      target.refundsPaise += item.refundPaise
      target.returnedCopies += sum(item.lines, (line) => line.quantity)
    }
    for (const expense of fairExpenses) if (!expense.paidByPartnerId) day(expense.businessDate).expensesPaise += expense.amountPaise
    for (const item of fairSettlements) {
      const target = day(item.businessDate)
      if (item.direction === 'received-from-partner') target.partnersInPaise += item.amountPaise
      else target.partnersOutPaise += item.amountPaise
    }
    const fairClosings = closings.filter((closing) => inFair(closing) && closing.status === 'closed')
    for (const closing of fairClosings) {
      const target = day(closing.businessDate)
      const check: CashCheckFigures = target.cashCheck ?? { expectedCashPaise: 0, countedCashPaise: 0, cashDifferencePaise: 0 }
      check.expectedCashPaise += closing.expectedClosingCashPaise
      check.countedCashPaise += closing.physicalClosingCashPaise
      check.cashDifferencePaise += closing.differencePaise
      // Online figures only from checks where online was counted, so expected less counted is the difference.
      if (closing.countedOnlinePaise !== undefined) {
        check.expectedOnlinePaise = (check.expectedOnlinePaise ?? 0) + (closing.expectedOnlinePaise ?? 0)
        check.countedOnlinePaise = (check.countedOnlinePaise ?? 0) + closing.countedOnlinePaise
        check.onlineDifferencePaise = (check.onlineDifferencePaise ?? 0) + (closing.onlineDifferencePaise ?? 0)
      }
      target.cashCheck = check
    }
    const cash = <T extends { paymentMode: string }>(item: T) => item.paymentMode === 'cash'
    // Only expenses paid with the shop's money come out of its cash and online.
    const shopExpenses = fairExpenses.filter((expense) => !expense.paidByPartnerId)
    const partnerMoney = (direction: string, inCash: boolean) => sum(fairSettlements.filter((item) => item.direction === direction && cash(item) === inCash), (item) => item.amountPaise)
    const collections: CollectionTotals = {
      cashPaise: sum(fairPayments.filter(isCashPayment), (payment) => payment.amountPaise),
      onlinePaise: sum(fairPayments.filter((payment) => !isCashPayment(payment)), (payment) => payment.amountPaise),
      refundsCashPaise: sum(refundsPaidHere.filter((item) => item.refundMode === 'cash'), (item) => item.refundPaise),
      refundsOnlinePaise: sum(refundsPaidHere.filter((item) => item.refundMode !== 'cash'), (item) => item.refundPaise),
      expensesCashPaise: sum(shopExpenses.filter(cash), (expense) => expense.amountPaise),
      expensesOnlinePaise: sum(shopExpenses.filter((expense) => !cash(expense)), (expense) => expense.amountPaise),
      memberPaidExpensesPaise: sum(fairExpenses.filter((expense) => expense.paidByPartnerId), (expense) => expense.amountPaise),
      partnersInCashPaise: partnerMoney('received-from-partner', true), partnersInOnlinePaise: partnerMoney('received-from-partner', false),
      partnersOutCashPaise: partnerMoney('paid-to-partner', true), partnersOutOnlinePaise: partnerMoney('paid-to-partner', false),
      netCashPaise: 0, netOnlinePaise: 0,
      cashDifferencePaise: sum(fairClosings, (closing) => closing.differencePaise),
      onlineDifferencePaise: sum(fairClosings, (closing) => closing.onlineDifferencePaise ?? 0),
      checkedDays: new Set(fairClosings.map((closing) => closing.businessDate)).size,
    }
    collections.netCashPaise = collections.cashPaise + collections.partnersInCashPaise - collections.refundsCashPaise - collections.expensesCashPaise - collections.partnersOutCashPaise
    collections.netOnlinePaise = collections.onlinePaise + collections.partnersInOnlinePaise - collections.refundsOnlinePaise - collections.expensesOnlinePaise - collections.partnersOutOnlinePaise

    // Shares by partner: sales from the bills, money owed from the partner ledger (what Partner balances shows).
    const rows = new Map<string, PartnerShareRow>()
    const row = (partnerId: string) => {
      let found = rows.get(partnerId)
      if (!found) {
        const partner = partners.find((item) => item.id === partnerId)
        found = { partnerId, name: partner?.name ?? 'Unknown partner', member: Boolean(partner?.member), copies: 0, netSalePaise: 0, storeSharePaise: 0, earningsPaise: 0, chargesPaise: 0, paidPaise: 0, receivedPaise: 0, balancePaise: 0 }
        rows.set(partnerId, found)
      }
      return found
    }
    for (const line of postedLines) {
      const target = row(line.settlementPartnerId)
      target.copies += line.quantity
      target.netSalePaise += line.netSellingAmountPaise
      target.earningsPaise += line.partnerEarningsPaise
    }
    for (const returned of returnedLines) {
      const line = lineById.get(returned.salesLineId)
      if (!line) continue
      const target = row(line.settlementPartnerId)
      target.copies -= returned.quantity
      target.netSalePaise -= returned.refundPaise
      target.earningsPaise -= returned.partnerEarningsReversalPaise
    }
    for (const entry of ledger.filter(inFair)) {
      const target = row(entry.partnerId)
      target.balancePaise += entry.signedAmountPaise
      if (entry.transactionType === 'partner-charge') target.chargesPaise -= entry.signedAmountPaise
      if (entry.transactionType === 'settlement-paid') target.paidPaise -= entry.signedAmountPaise
      if (entry.transactionType === 'settlement-received') target.receivedPaise += entry.signedAmountPaise
    }
    for (const target of rows.values()) target.storeSharePaise = target.netSalePaise - target.earningsPaise
    const partnerRows = [...rows.values()].filter((item) => item.copies || item.netSalePaise || item.balancePaise || item.paidPaise || item.chargesPaise || item.receivedPaise)
      .sort((left, right) => right.netSalePaise - left.netSalePaise || left.name.localeCompare(right.name))

    // Books and combo packs
    const supplyById = new Map(supplies.map((supply) => [supply.id, supply]))
    const bookRows = new Map<string, BookShareRow>()
    const bookRow = (supplyId: string) => {
      let found = bookRows.get(supplyId)
      if (!found) {
        const supply = supplyById.get(supplyId)
        found = {
          bookSupplyId: supplyId, bookId: supply?.bookId, supplierId: supply?.settlementPartnerId, title: books.find((book) => book.id === supply?.bookId)?.title ?? 'Unknown book',
          supplierName: partners.find((partner) => partner.id === supply?.settlementPartnerId)?.name ?? 'Unknown partner',
          quantity: 0, inPacks: 0, netSalePaise: 0, storeSharePaise: 0, partnerEarningsPaise: 0,
        }
        bookRows.set(supplyId, found)
      }
      return found
    }
    const packRows = new Map<string, PackRow & { billIds: Set<string> }>()
    for (const line of postedLines) {
      const target = bookRow(line.bookSupplyId)
      target.quantity += line.quantity
      if (line.comboPackId) target.inPacks += line.quantity
      target.netSalePaise += line.netSellingAmountPaise
      target.partnerEarningsPaise += line.partnerEarningsPaise
      if (!line.comboPackId) continue
      let pack = packRows.get(line.comboPackId)
      if (!pack) {
        pack = { comboPackId: line.comboPackId, name: line.comboPackName ?? 'Combo pack', bills: 0, packsSold: 0, netSalePaise: 0, storeSharePaise: 0, partnerEarningsPaise: 0, billIds: new Set() }
        packRows.set(line.comboPackId, pack)
      }
      if (!pack.billIds.has(line.billId)) { pack.billIds.add(line.billId); pack.bills += 1; pack.packsSold += line.quantity }
      pack.netSalePaise += line.netSellingAmountPaise
      pack.partnerEarningsPaise += line.partnerEarningsPaise
    }
    for (const returned of returnedLines) {
      const target = bookRow(returned.bookSupplyId)
      target.quantity -= returned.quantity
      target.netSalePaise -= returned.refundPaise
      target.partnerEarningsPaise -= returned.partnerEarningsReversalPaise
      const line = lineById.get(returned.salesLineId)
      if (line?.comboPackId) {
        target.inPacks -= returned.quantity
        const pack = packRows.get(line.comboPackId)
        if (pack) { pack.netSalePaise -= returned.refundPaise; pack.partnerEarningsPaise -= returned.partnerEarningsReversalPaise }
      }
    }
    for (const target of bookRows.values()) target.storeSharePaise = target.netSalePaise - target.partnerEarningsPaise
    const bookList = [...bookRows.values()].filter((item) => item.quantity !== 0 || item.netSalePaise !== 0)
      .sort((left, right) => right.quantity - left.quantity || left.title.localeCompare(right.title))
    const packList = [...packRows.values()].map(({ billIds: _ignored, ...pack }) => ({ ...pack, storeSharePaise: pack.netSalePaise - pack.partnerEarningsPaise }))
      .sort((left, right) => right.packsSold - left.packsSold || left.name.localeCompare(right.name))

    const dayList = [...days.values()].sort((left, right) => left.date.localeCompare(right.date))
    let salesSoFar = 0, cashSoFar = 0, onlineSoFar = 0
    for (const item of dayList) {
      salesSoFar += item.salesPaise - item.refundsPaise; cashSoFar += item.cashPaise; onlineSoFar += item.onlinePaise
      item.salesToDatePaise = salesSoFar; item.cashToDatePaise = cashSoFar; item.onlineToDatePaise = onlineSoFar
    }
    return { sales, days: dayList, collections, partners: partnerRows, books: bookList, packs: packList }
  }
}

export function collectionsCsv(days: CollectionDay[]): string {
  return toCsv([
    ['Date', 'Bills', 'Copies sold', 'Copies returned', 'Sales', 'Cash from bills', 'Online from bills', 'Refunds', 'Paid short', 'Paid extra', 'Expenses', 'From partners', 'To partners', 'Cash expected', 'Cash counted', 'Cash difference', 'Online expected', 'Online counted', 'Online difference', 'Net sales so far', 'Cash so far', 'Online so far'],
    ...days.map((day) => [
      day.date, day.billCount, day.copies, day.returnedCopies, rupees(day.salesPaise), rupees(day.cashPaise), rupees(day.onlinePaise), rupees(day.refundsPaise), rupees(day.shortPaise), rupees(day.extraPaise),
      rupees(day.expensesPaise), rupees(day.partnersInPaise), rupees(day.partnersOutPaise),
      ...(day.cashCheck ? [rupees(day.cashCheck.expectedCashPaise), rupees(day.cashCheck.countedCashPaise), rupees(day.cashCheck.cashDifferencePaise)] : ['', '', '']),
      ...(day.cashCheck?.countedOnlinePaise !== undefined ? [rupees(day.cashCheck.expectedOnlinePaise ?? 0), rupees(day.cashCheck.countedOnlinePaise), rupees(day.cashCheck.onlineDifferencePaise ?? 0)] : ['', '', '']),
      rupees(day.salesToDatePaise), rupees(day.cashToDatePaise), rupees(day.onlineToDatePaise),
    ]),
  ])
}

export function partnerSharesCsv(rows: PartnerShareRow[]): string {
  return toCsv([
    ['Partner', 'Copies', 'Net sales', 'OnlyCartoons share', 'Partner earnings', 'Charges', 'Paid to partner', 'Received from partner', 'Balance (we owe)'],
    ...rows.map((row) => [row.name, row.copies, rupees(row.netSalePaise), rupees(row.storeSharePaise), rupees(row.earningsPaise), rupees(row.chargesPaise), rupees(row.paidPaise), rupees(row.receivedPaise), rupees(row.balancePaise)]),
  ])
}

export function booksCsv(rows: BookShareRow[]): string {
  return toCsv([
    ['Book', 'Supplier', 'Copies', 'In combo packs', 'Net sales', 'OnlyCartoons share', 'Partner earnings'],
    ...rows.map((row) => [row.title, row.supplierName, row.quantity, row.inPacks, rupees(row.netSalePaise), rupees(row.storeSharePaise), rupees(row.partnerEarningsPaise)]),
  ])
}

export function packsCsv(rows: PackRow[]): string {
  return toCsv([
    ['Combo pack', 'Bills', 'Packs sold', 'Net sales', 'OnlyCartoons share', 'Partner earnings'],
    ...rows.map((row) => [row.name, row.bills, row.packsSold, rupees(row.netSalePaise), rupees(row.storeSharePaise), rupees(row.partnerEarningsPaise)]),
  ])
}
