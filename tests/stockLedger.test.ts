import { describe, expect, it } from 'vitest'
import { stockLedger } from '../src/domain/stockLedger'

let n = 0
const move = (bookSupplyId: string, movementType: string, quantityDelta: number, businessDate: string, sourceType = 'X', fairId = 'F') =>
  ({ type: 'InventoryMovement', id: String(n++), fairId, bookSupplyId, movementType, quantityDelta, sourceType, sourceId: 's', businessDate, reason: '', updatedAt: '' }) as never

describe('stockLedger: received, sold and left per book and per day', () => {
  const movements = [
    move('b1', 'receipt', 10, '2026-12-18', 'InventoryReceipt'),
    move('b1', 'sale', -2, '2026-12-18', 'SalesBill'),
    move('b1', 'sale', -3, '2026-12-19', 'SalesBill'),
    move('b1', 'return', 1, '2026-12-19', 'SalesReturn'),
    move('b1', 'adjustment', -1, '2026-12-20', 'StockCount'),
    move('b1', 'carry-forward', 4, '2026-12-17', 'FairClose'),
    move('b2', 'receipt', 5, '2026-12-19', 'InventoryReceipt'),
    move('b2', 'sale', -5, '2026-12-19', 'SalesBill'),
    move('b2', 'sale', -1, '2026-12-19', 'SalesBill', 'OTHER'),
  ]

  it('adds up each book for the fair', () => {
    const { books } = stockLedger(movements, 'F')
    const b1 = books.get('b1')!
    expect(b1).toMatchObject({ received: 14, sold: 4, other: -1, left: 9 })
    expect(books.get('b2')).toMatchObject({ received: 5, sold: 5, other: 0, left: 0 })
  })

  it('lists each book day by day, oldest first, with the copies left at the end of each day', () => {
    const days = stockLedger(movements, 'F').books.get('b1')!.days
    expect(days.map((day) => [day.date, day.received, day.sold, day.other, day.left])).toEqual([
      ['2026-12-17', 4, 0, 0, 4],
      ['2026-12-18', 10, 2, 0, 12],
      ['2026-12-19', 0, 2, 0, 10],
      ['2026-12-20', 0, 0, -1, 9],
    ])
  })

  it('totals the whole fair day by day', () => {
    const days = stockLedger(movements, 'F').days
    expect(days.find((day) => day.date === '2026-12-19')).toMatchObject({ received: 5, sold: 7, left: 10 })
  })

  it('counts a void or customer return against the sales, and fair-close returns as other', () => {
    const { books } = stockLedger([
      move('b1', 'receipt', 3, '2026-12-18', 'InventoryReceipt'),
      move('b1', 'sale', -1, '2026-12-18', 'SalesBill'),
      move('b1', 'return', 1, '2026-12-18', 'SalesBillVoid'),
      move('b1', 'return', -2, '2026-12-21', 'FairClose'),
    ], 'F')
    expect(books.get('b1')).toMatchObject({ received: 3, sold: 0, other: -2, left: 1 })
  })
})
