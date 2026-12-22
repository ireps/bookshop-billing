import type { EntityEnvelope } from '../types/domain'

type Rec<K extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: K }>

export interface DayRecords {
  bills: Rec<'SalesBill'>[]; payments: Rec<'Payment'>[]; expenses: Rec<'Expense'>[]
  settlements: Rec<'PartnerSettlement'>[]; returns: Rec<'SalesReturn'>[]
}

export const isCashPayment = (payment: { paymentMode: string }) => payment.paymentMode === 'cash' || payment.paymentMode === 'split-cash'

/**
 * What one fair's day should have brought in. Cash: float + cash from bills and partners, less cash spent, paid to
 * partners and refunded. Online (PhonePe): online from bills and partners, which is what the PhonePe app shows received.
 */
export function expectedForDay(records: DayRecords, fairId: string, businessDate: string, openingFloatPaise: number) {
  const posted = new Set(records.bills.filter((bill) => bill.status === 'posted' && bill.fairId === fairId && bill.businessDate === businessDate).map((bill) => bill.id))
  const dayPayments = records.payments.filter((payment) => posted.has(payment.billId))
  const cashSalesPaise = dayPayments.filter(isCashPayment).reduce((sum, payment) => sum + payment.amountPaise, 0)
  const onlineSalesPaise = dayPayments.filter((payment) => !isCashPayment(payment)).reduce((sum, payment) => sum + payment.amountPaise, 0)
  const sameDay = <T extends { fairId: string; businessDate: string }>(item: T) => item.fairId === fairId && item.businessDate === businessDate
  const cashExpenses = records.expenses.filter((expense) => sameDay(expense) && expense.paymentMode === 'cash' && !expense.paidByPartnerId).reduce((sum, expense) => sum + expense.amountPaise, 0)
  const settlements = records.settlements.filter(sameDay)
  const total = (direction: string, mode: 'cash' | 'online') => settlements.filter((item) => item.direction === direction && (mode === 'cash' ? item.paymentMode === 'cash' : item.paymentMode !== 'cash')).reduce((sum, item) => sum + item.amountPaise, 0)
  const cashRefunds = records.returns.filter((item) => sameDay(item) && item.refundMode === 'cash').reduce((sum, item) => sum + item.refundPaise, 0)
  const partnersInCashPaise = total('received-from-partner', 'cash')
  const partnersOutCashPaise = total('paid-to-partner', 'cash')
  const partnersInOnlinePaise = total('received-from-partner', 'online')
  return {
    cashSalesPaise, onlineSalesPaise,
    // The parts, so the cash check can show how the expected amounts are made up.
    partnersInCashPaise, partnersOutCashPaise, cashExpensesPaise: cashExpenses, cashRefundsPaise: cashRefunds, partnersInOnlinePaise,
    expectedClosingCashPaise: openingFloatPaise + cashSalesPaise + partnersInCashPaise - cashExpenses - partnersOutCashPaise - cashRefunds,
    expectedOnlinePaise: onlineSalesPaise + partnersInOnlinePaise,
  }
}

/** A saved cash check worked out again from the day's records (after a bill's payment changed). */
export function recalculatedClosing(closing: Rec<'DailyClosing'>, records: DayRecords, now: string): Rec<'DailyClosing'> {
  const expected = expectedForDay(records, closing.fairId, closing.businessDate, closing.openingFloatPaise)
  const updated: Rec<'DailyClosing'> = {
    ...closing, expectedClosingCashPaise: expected.expectedClosingCashPaise,
    differencePaise: closing.physicalClosingCashPaise - expected.expectedClosingCashPaise,
    expectedOnlinePaise: expected.expectedOnlinePaise, updatedAt: now,
  }
  if (closing.countedOnlinePaise !== undefined) updated.onlineDifferencePaise = closing.countedOnlinePaise - expected.expectedOnlinePaise
  return updated
}
