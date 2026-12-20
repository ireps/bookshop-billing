import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { DeletionService } from '../src/services/deletion'
import { BookService, FairService, PartnerService } from '../src/services/masterData'
import { InventoryService, SalesService } from '../src/services/transactions'
import { ExpenseService, FairCloseService, ReconciliationService, SettlementService } from '../src/services/finance'
import type { EntityEnvelope } from '../src/types/domain'
import { repository, seedShop, type SeededShop } from './uiSeed'

type Of<K extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: K }>
let shop: SeededShop
const deletion = () => new DeletionService(repository)
const all = async <K extends EntityEnvelope['type']>(type: K) => await repository.getAll(type) as Of<K>[]
const stockA = async () => (await new InventoryService(repository).availableStock(shop.fairAId))[shop.supplyId] ?? 0
const billA11 = async () => (await all('SalesBill')).find((bill) => bill.fairId === shop.fairAId && bill.billNumber === '11')!

beforeEach(async () => {
  await db.delete()
  await db.open()
  shop = await seedShop()
})

describe('Erasing transactions', () => {
  it('erases a bill with its lines, payments, stock movements, partner earnings and history', async () => {
    const bill = await billA11()
    expect(await stockA()).toBe(4)
    const plan = await deletion().plan('SalesBill', bill.id)
    expect(plan.blocked).toBeUndefined()
    expect(plan.label).toBe('Bill A · 11 (Fair A, 2026-12-19, ₹198.00)')
    await deletion().erase('SalesBill', bill.id)
    expect((await all('SalesBill')).some((item) => item.id === bill.id)).toBe(false)
    expect((await all('SalesLine')).some((item) => item.billId === bill.id)).toBe(false)
    expect((await all('Payment')).some((item) => item.billId === bill.id)).toBe(false)
    expect((await all('InventoryMovement')).some((item) => item.sourceId === bill.id)).toBe(false)
    expect((await all('PartnerLedgerEntry')).some((item) => item.sourceId === bill.id)).toBe(false)
    expect(await stockA()).toBe(5)
  })

  it('erases a bill\'s returns with it, and can erase a return on its own', async () => {
    const bill = await billA11()
    const line = (await all('SalesLine')).find((item) => item.billId === bill.id)!
    const sales = new SalesService(repository)
    const returned = await sales.returnBooks({ billId: bill.id, businessDate: '2026-12-20', items: [{ salesLineId: line.id, quantity: 1 }], refundMode: 'cash', reason: 'Damaged' })
    expect(await stockA()).toBe(5)
    await deletion().erase('SalesReturn', returned.id)
    expect(await all('SalesReturn')).toHaveLength(0)
    expect((await all('PartnerLedgerEntry')).some((item) => item.sourceId === returned.id)).toBe(false)
    expect(await stockA()).toBe(4)

    const again = await sales.returnBooks({ billId: bill.id, businessDate: '2026-12-20', items: [{ salesLineId: line.id, quantity: 1 }], refundMode: 'cash', reason: 'Damaged' })
    await deletion().erase('SalesBill', bill.id)
    expect((await all('SalesReturn')).some((item) => item.id === again.id)).toBe(false)
    expect((await all('InventoryMovement')).some((item) => item.sourceId === again.id)).toBe(false)
    expect(await stockA()).toBe(5)
  })

  it('erases expenses, settlements and daily cash checks with their partner ledger entries', async () => {
    const expense = await new ExpenseService(repository).create({
      fairId: shop.fairAId, category: 'Charge', businessDate: '2026-12-20', amountPaise: 1000, paymentMode: 'cash', paidBy: 'Shop',
      partnerId: shop.creatorId, chargeType: 'partner', reason: 'Bag', notes: '',
    })
    const settlement = await new SettlementService(repository).settle({
      fairId: shop.fairAId, partnerId: shop.creatorId, direction: 'paid-to-partner', amountPaise: 500, paymentMode: 'cash', reference: '', businessDate: '2026-12-20',
    })
    const closing = await new ReconciliationService(repository).closeDay({ fairId: shop.fairAId, businessDate: '2026-12-20', openingFloatPaise: 0, reason: '' }, 0)
    // The cash check counts the cash expense and settlement, so it goes first.
    expect((await deletion().plan('Expense', expense.id)).blocked).toContain('daily cash check')
    await deletion().erase('DailyClosing', closing.id)
    await deletion().erase('Expense', expense.id)
    await deletion().erase('PartnerSettlement', settlement.id)
    expect(await all('Expense')).toHaveLength(0)
    expect(await all('PartnerSettlement')).toHaveLength(0)
    expect(await all('DailyClosing')).toHaveLength(0)
    const ledgerSources = (await all('PartnerLedgerEntry')).map((item) => item.sourceId)
    expect(ledgerSources).not.toContain(expense.id)
    expect(ledgerSources).not.toContain(settlement.id)
  })

  it('erases a stock receipt, but not one whose copies were already sold', async () => {
    const receipts = await all('InventoryReceipt')
    const creatorReceiptA = receipts.find((item) => item.fairId === shop.fairAId && item.partnerId === shop.creatorId)!
    const plan = await deletion().plan('InventoryReceipt', creatorReceiptA.id)
    expect(plan.blocked).toContain('Test Book')
    await expect(deletion().erase('InventoryReceipt', creatorReceiptA.id)).rejects.toThrow('below zero')

    await new InventoryService(repository).receive(shop.fairAId, '2026-12-20', [{ bookSupplyId: shop.supplyId, quantity: 2 }])
    const extra = (await all('InventoryReceipt')).find((item) => !receipts.some((old) => old.id === item.id))!
    expect(await stockA()).toBe(6)
    await deletion().erase('InventoryReceipt', extra.id)
    expect(await stockA()).toBe(4)
  })

  it('erases one posted stock count line', async () => {
    await new InventoryService(repository).postCount(shop.fairAId, [{ bookSupplyId: shop.supplyId, countedQuantity: 2 }], 'Counted', '2026-12-20')
    const count = (await all('InventoryMovement')).find((item) => item.sourceType === 'StockCount')!
    expect(await stockA()).toBe(2)
    await deletion().erase('StockCount', count.id)
    expect(await stockA()).toBe(4)
    expect((await all('AuditLog')).some((item) => item.id === `stock-count-audit:${count.sourceId}`)).toBe(false)
  })

  it('erases a fair close: the fair opens again and carried stock leaves the next fair', async () => {
    const stock = await new InventoryService(repository).availableStock(shop.fairAId)
    const close = await new FairCloseService(repository).closeFair(shop.fairAId, shop.fairBId, '2026-12-21', 'Fair ended',
      Object.entries(stock).filter(([, quantity]) => quantity > 0).map(([bookSupplyId, quantity]) => ({ bookSupplyId, returned: 0, carried: quantity, damaged: 0, missing: 0 })))
    expect((await all('Fair')).find((fair) => fair.id === shop.fairAId)!.status).toBe('closed')
    await deletion().erase('FairClosing', close.id)
    expect((await all('Fair')).find((fair) => fair.id === shop.fairAId)!.status).toBe('active')
    expect((await all('InventoryMovement')).some((item) => item.sourceId === close.id)).toBe(false)
    expect(await stockA()).toBe(4)
    expect((await new InventoryService(repository).availableStock(shop.fairBId))[shop.supplyId]).toBe(4)
  })

  it('does not erase a bill at a closed fair', async () => {
    const fair = (await all('Fair')).find((item) => item.id === shop.fairAId)!
    await new FairService(repository).update({ ...fair, status: 'closed' }, 'Closed')
    const plan = await deletion().plan('SalesBill', (await billA11()).id)
    expect(plan.blocked).toContain('Fair A is closed')
  })
})

describe('Erasing master data', () => {
  it('erases a partner, book, price line or fair that nothing uses', async () => {
    const partner = await new PartnerService(repository).create({ name: 'Spare', partnerType: 'creator', contact: '', notes: '', defaultStoreShareBps: 5000, active: true })
    const book = await new BookService(repository).createBook({ title: 'Spare Book', creatorPartnerId: partner.id, isbn: '', edition: '', active: true })
    const price = await new BookService(repository).createSupply({ bookId: book.id, settlementPartnerId: partner.id, mrpPaise: 100, effectiveDate: '2026-01-01', active: true })
    const fair = await new FairService(repository).create({ name: 'Spare Fair', location: '', startDate: '2027-01-01', endDate: '2027-01-02', status: 'active', defaultDiscountBps: 0, billBooks: ['A'] })
    expect((await deletion().plan('Partner', partner.id)).blocked).toContain('Spare Book')
    await deletion().erase('BookSupply', price.id)
    await deletion().erase('Book', book.id)
    await deletion().erase('Partner', partner.id)
    await deletion().erase('Fair', fair.id)
    const ids = new Set((await repository.getAll()).map((item) => item.id))
    for (const id of [partner.id, book.id, price.id, fair.id]) expect(ids.has(id)).toBe(false)
  })

  it('refuses to erase master data that is in use and offers to make it inactive', async () => {
    const plan = await deletion().plan('BookSupply', shop.supplyId)
    expect(plan.blocked).toBeTruthy()
    expect(plan.canDeactivate).toBe(true)
    await expect(deletion().erase('BookSupply', shop.supplyId)).rejects.toThrow()
    await deletion().deactivate('BookSupply', shop.supplyId)
    expect((await all('BookSupply')).find((item) => item.id === shop.supplyId)!.active).toBe(false)
    expect((await deletion().plan('Fair', shop.fairAId)).blocked).toBeTruthy()
    expect((await deletion().plan('Fair', shop.fairAId)).canDeactivate).toBe(false)
  })
})

describe('Erasing: review fixes', () => {
  it('refuses to erase a bill already counted in that day\'s cash check', async () => {
    const bill = await billA11()
    await new ReconciliationService(repository).closeDay({ fairId: shop.fairAId, businessDate: bill.businessDate, openingFloatPaise: 0, reason: '' }, bill.netSalePaise)
    const plan = await deletion().plan('SalesBill', bill.id)
    expect(plan.blocked).toContain('daily cash check for Fair A on 2026-12-19')
  })

  it('refuses to erase a bill whose return is at a closed fair', async () => {
    const bill = await billA11()
    const line = (await all('SalesLine')).find((item) => item.billId === bill.id)!
    const returned = await new SalesService(repository).returnBooks({ billId: bill.id, businessDate: '2026-12-20', items: [{ salesLineId: line.id, quantity: 1 }], refundMode: 'cash', reason: 'Damaged' })
    // Returns go back to the bill's fair today; an older return could sit at another fair.
    const movement = (await all('InventoryMovement')).find((item) => item.sourceId === returned.id)!
    await repository.put({ ...movement, fairId: shop.fairBId }, movement.id)
    const fairB = (await all('Fair')).find((item) => item.id === shop.fairBId)!
    await new FairService(repository).update({ ...fairB, status: 'closed' }, 'Closed')
    expect((await deletion().plan('SalesBill', bill.id)).blocked).toContain('Fair B is closed')
  })

  it('erases an older fair close whose stock moves point at the fair instead of the close', async () => {
    const stock = await new InventoryService(repository).availableStock(shop.fairAId)
    const close = await new FairCloseService(repository).closeFair(shop.fairAId, null, '2026-12-21', 'Fair ended',
      Object.entries(stock).filter(([, quantity]) => quantity > 0).map(([bookSupplyId, quantity]) => ({ bookSupplyId, returned: quantity, carried: 0, damaged: 0, missing: 0 })))
    for (const movement of (await all('InventoryMovement')).filter((item) => item.sourceId === close.id)) {
      await repository.put({ ...movement, sourceId: shop.fairAId }, movement.id)
    }
    await deletion().erase('FairClosing', close.id)
    expect((await all('InventoryMovement')).some((item) => item.sourceType === 'FairClose')).toBe(false)
    expect(await stockA()).toBe(4)
  })
})
