// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import Sales from '../src/features/Sales'
import { SalesService } from '../src/services/transactions'
import type { EntityEnvelope } from '../src/types/domain'
import { repository, seedShop, type SeededShop } from './uiSeed'

type Rec<K extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: K }>
let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  window.location.hash = ''
  useAppStore.setState({ destination: 'sales', inventoryTab: 'stock', storageProtection: 'checking', lastBackupAt: null })
  shop = await seedShop()
  localStorage.setItem('onlycartoons.currentFair', shop.fairAId)
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

const linesOf = async (billId: string) => (await repository.getAll('SalesLine') as Rec<'SalesLine'>[]).filter((line) => line.billId === billId)
const billNo = async (number: string) => (await repository.getAll('SalesBill') as Rec<'SalesBill'>[]).find((bill) => bill.fairId === shop.fairAId && bill.billNumber === number)!

describe('Discount on the whole bill (service)', () => {
  it('takes the discount off the total and spreads it over the books by their prices', async () => {
    // Test Book ₹198 (MRP ₹220, 50% of MRP) + Publisher Book ₹300 (MRP ₹300, 30%) = ₹498; ₹48 off → ₹450.
    await new SalesService(repository).saveSale({
      fairId: shop.fairAId, billBookCode: 'A', billNumber: '40', businessDate: '2026-12-19', paymentMode: 'cash', billDiscountPaise: 4800,
      lines: [
        { bookSupplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800 },
        { bookSupplyId: shop.publisherSupplyId, quantity: 1, mrpUnitPaise: 30000, saleUnitPaise: 30000 },
      ],
    })
    const bill = await billNo('40')
    expect(bill).toMatchObject({ netSalePaise: 45000, billDiscountPaise: 4800, grossMrpPaise: 52000, discountPaise: 7000 })
    const lines = await linesOf(bill.id)
    const net = Object.fromEntries(lines.map((line) => [line.bookSupplyId, line.netSellingAmountPaise]))
    // 4800 × 198/498 = 1908.4 → 1908; 4800 × 300/498 = 2891.6 → 2892.
    expect(net[shop.supplyId]).toBe(19800 - 1908)
    expect(net[shop.publisherSupplyId]).toBe(30000 - 2892)
    expect(lines.reduce((sum, line) => sum + line.netSellingAmountPaise, 0)).toBe(45000)
    // The usual share rules then apply to each book's lower amount.
    const publisher = lines.find((line) => line.bookSupplyId === shop.publisherSupplyId)!
    expect(publisher.storeShareEntitlementPaise + publisher.partnerEarningsPaise).toBe(publisher.netSellingAmountPaise)
  })

  it('refuses a discount bigger than the bill', async () => {
    await expect(new SalesService(repository).saveSale({
      fairId: shop.fairAId, billBookCode: 'A', billNumber: '41', businessDate: '2026-12-19', paymentMode: 'cash', billDiscountPaise: 20000,
      lines: [{ bookSupplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800 }],
    })).rejects.toThrow('The discount can’t be more than the bill total')
  })
})

describe('Discount on the whole bill (till)', () => {
  async function openWithBook() {
    render(<Sales />)
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
    fireEvent.click(await screen.findByRole('button', { name: 'Add Test Book to the bill' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Add Publisher Book to the bill' }))
    return screen.getByRole('region', { name: 'Bill' })
  }

  it('takes ₹ or % off the total, shows it, and saves it', async () => {
    const bill = await openWithBook()
    await within(bill).findByText('₹468.00')
    fireEvent.change(within(bill).getByLabelText('Discount on total'), { target: { value: '10' } })
    fireEvent.click(within(bill).getByRole('button', { name: '%' }))
    expect(await within(bill).findByText('− ₹46.80')).toBeTruthy()
    expect(within(bill).getByText('₹421.20')).toBeTruthy()
    fireEvent.click(within(bill).getByRole('button', { name: '₹' }))
    expect(await within(bill).findByText('₹458.00')).toBeTruthy()
    fireEvent.change(within(bill).getByLabelText('Discount on total'), { target: { value: '48' } })
    fireEvent.click(within(bill).getByRole('button', { name: 'Save bill · ₹420.00' }))
    await waitFor(async () => expect((await billNo('12'))?.billDiscountPaise).toBe(4800))
  })

  it('says when the discount is more than the total', async () => {
    const bill = await openWithBook()
    fireEvent.change(await within(bill).findByLabelText('Discount on total'), { target: { value: '600' } })
    expect(await within(bill).findByText('The discount can’t be more than the bill total.')).toBeTruthy()
  })

  it('an edited bill opens with its discount', async () => {
    await new SalesService(repository).saveSale({
      fairId: shop.fairAId, billBookCode: 'A', billNumber: '42', businessDate: '2026-12-19', paymentMode: 'cash', billDiscountPaise: 1800,
      lines: [{ bookSupplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800 }],
    })
    render(<Sales />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open bill A · 42' }))
    const dialog = await screen.findByRole('dialog', { name: 'Bill A · 42' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Edit bill' }))
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('42'))
    const bill = screen.getByRole('region', { name: 'Bill' })
    await waitFor(() => expect((within(bill).getByLabelText('Discount on total') as HTMLInputElement).value).toBe('18.00'))
    expect(within(bill).getByText('₹180.00')).toBeTruthy()
  })
})

describe('Discount on the whole bill (bill view)', () => {
  it('shows the discount when the bill is opened', async () => {
    await new SalesService(repository).saveSale({
      fairId: shop.fairAId, billBookCode: 'A', billNumber: '43', businessDate: '2026-12-19', paymentMode: 'cash', billDiscountPaise: 1800,
      lines: [{ bookSupplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800 }],
    })
    render(<Sales />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open bill A · 43' }))
    const dialog = await screen.findByRole('dialog', { name: 'Bill A · 43' })
    expect(await within(dialog).findByText('Discount on total')).toBeTruthy()
    expect(within(dialog).getByText('− ₹18.00')).toBeTruthy()
  })
})

describe('Discount on the whole bill: review fixes', () => {
  it('editing a discounted combo-pack bill keeps the pack split by book price', async () => {
    const { ComboPackService } = await import('../src/services/comboPacks')
    const pack = await new ComboPackService(repository).create({ name: 'Duo', pricePaise: 40000, active: true, items: [
      { bookSupplyId: shop.supplyId, packShareBps: 0, pricePaise: 10000, storeShareBps: 3000 },
      { bookSupplyId: shop.publisherSupplyId, packShareBps: 0, pricePaise: 30000, storeShareBps: 3000 },
    ] })
    const sales = new SalesService(repository)
    await sales.saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '50', businessDate: '2026-12-19', paymentMode: 'cash', billDiscountPaise: 40000, lines: [], packs: [{ comboPackId: pack.id, quantity: 1 }] })
    const first = await billNo('50')
    await sales.saveSale({ fairId: shop.fairAId, billBookCode: 'A', billNumber: '50', businessDate: '2026-12-19', paymentMode: 'cash', lines: [], packs: [{ comboPackId: pack.id, quantity: 1 }], editingBillId: first.id, correctionReason: 'No discount after all' })
    const net = Object.fromEntries((await linesOf(first.id)).map((line) => [line.bookSupplyId, line.netSellingAmountPaise]))
    expect(net[shop.supplyId]).toBe(10000)
    expect(net[shop.publisherSupplyId]).toBe(30000)
  })

  it('a discount does not carry over once every book is removed by hand', async () => {
    render(<Sales />)
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
    fireEvent.click(await screen.findByRole('button', { name: 'Add Test Book to the bill' }))
    const bill = screen.getByRole('region', { name: 'Bill' })
    fireEvent.change(await within(bill).findByLabelText('Discount on total'), { target: { value: '20' } })
    fireEvent.click(within(bill).getByRole('button', { name: 'Remove Test Book from the bill' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Add Test Book to the bill' }))
    await waitFor(() => expect((within(bill).getByLabelText('Discount on total') as HTMLInputElement).value).toBe(''))
  })
})

describe('Discount on the whole bill: re-saving', () => {
  it('re-saving a discounted pack bill unchanged keeps every amount', async () => {
    const { ComboPackService } = await import('../src/services/comboPacks')
    const pack = await new ComboPackService(repository).create({ name: 'Trio', pricePaise: 30100, active: true, items: [
      { bookSupplyId: shop.supplyId, packShareBps: 0, pricePaise: 10033, storeShareBps: 3000 },
      { bookSupplyId: shop.publisherSupplyId, packShareBps: 0, pricePaise: 20067, storeShareBps: 3000 },
    ] })
    const sales = new SalesService(repository)
    const input = { fairId: shop.fairAId, billBookCode: 'A', billNumber: '51', businessDate: '2026-12-19', paymentMode: 'cash' as const, billDiscountPaise: 27777, lines: [], packs: [{ comboPackId: pack.id, quantity: 1 }] }
    await sales.saveSale(input)
    const first = await billNo('51')
    const before = (await linesOf(first.id)).map((line) => [line.bookSupplyId, line.netSellingAmountPaise, line.partnerEarningsPaise]).sort()
    for (let i = 0; i < 3; i++) await sales.saveSale({ ...input, editingBillId: first.id, correctionReason: 'Same' })
    const after = (await linesOf(first.id)).map((line) => [line.bookSupplyId, line.netSellingAmountPaise, line.partnerEarningsPaise]).sort()
    expect(after).toEqual(before)
  })
})

describe('Use MRP on the bill', () => {
  it('sets a book to its MRP in one tap and saves it at MRP', async () => {
    render(<Sales />)
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
    fireEvent.click(await screen.findByRole('button', { name: 'Add Test Book to the bill' }))
    const bill = screen.getByRole('region', { name: 'Bill' })
    fireEvent.click(within(bill).getByRole('button', { name: 'Use MRP for Test Book' }))
    expect((within(bill).getByLabelText('Price of Test Book (₹ each)') as HTMLInputElement).value).toBe('220.00')
    expect(within(bill).queryByRole('button', { name: 'Use MRP for Test Book' })).toBeNull()
    fireEvent.click(within(bill).getByRole('button', { name: 'Use list price' }))
    expect((within(bill).getByLabelText('Price of Test Book (₹ each)') as HTMLInputElement).value).toBe('198.00')
    fireEvent.click(within(bill).getByRole('button', { name: 'Use MRP for Test Book' }))
    fireEvent.click(within(bill).getByRole('button', { name: 'Save bill · ₹220.00' }))
    await waitFor(async () => expect((await billNo('12'))?.netSalePaise).toBe(22000))
  })
})

describe('No discount on a book', () => {
  it('a book marked no discount keeps its full price; the others take the whole discount', async () => {
    await new SalesService(repository).saveSale({
      fairId: shop.fairAId, billBookCode: 'A', billNumber: '60', businessDate: '2026-12-19', paymentMode: 'cash', billDiscountPaise: 3000,
      lines: [
        { bookSupplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, noBillDiscount: true },
        { bookSupplyId: shop.publisherSupplyId, quantity: 1, mrpUnitPaise: 30000, saleUnitPaise: 27000 },
      ],
    })
    const bill = await billNo('60')
    expect(bill.netSalePaise).toBe(19800 + 27000 - 3000)
    const lines = await linesOf(bill.id)
    const test = lines.find((line) => line.bookSupplyId === shop.supplyId)!
    expect(test).toMatchObject({ netSellingAmountPaise: 19800, noBillDiscount: true })
    expect(lines.find((line) => line.bookSupplyId === shop.publisherSupplyId)!.netSellingAmountPaise).toBe(24000)
  })

  it('refuses a discount bigger than the books it applies to', async () => {
    await expect(new SalesService(repository).saveSale({
      fairId: shop.fairAId, billBookCode: 'A', billNumber: '61', businessDate: '2026-12-19', paymentMode: 'cash', billDiscountPaise: 20000,
      lines: [
        { bookSupplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800, noBillDiscount: true },
        { bookSupplyId: shop.publisherSupplyId, quantity: 1, mrpUnitPaise: 30000, saleUnitPaise: 10000 },
      ],
    })).rejects.toThrow('The discount can’t be more than the books it applies to')
  })

  it('at the till: a % discount leaves that book out, and an edited bill keeps the choice', async () => {
    render(<Sales />)
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
    fireEvent.click(await screen.findByRole('button', { name: 'Add Test Book to the bill' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Add Publisher Book to the bill' }))
    const bill = screen.getByRole('region', { name: 'Bill' })
    expect(within(bill).queryByRole('button', { name: 'No discount on Test Book' })).toBeNull()
    fireEvent.change(within(bill).getByLabelText('Discount on total'), { target: { value: '10' } })
    fireEvent.click(within(bill).getByRole('button', { name: '%' }))
    fireEvent.click(within(bill).getByRole('button', { name: 'No discount on Test Book' }))
    // 10% of Publisher Book's ₹270 only.
    expect(await within(bill).findByText('− ₹27.00')).toBeTruthy()
    expect(within(bill).getByText('₹441.00')).toBeTruthy()
    expect(within(bill).getByText(/not discounted/)).toBeTruthy()
    fireEvent.click(within(bill).getByRole('button', { name: 'Save bill · ₹441.00' }))
    await waitFor(async () => expect((await billNo('12'))?.netSalePaise).toBe(44100))
    const saved = await billNo('12')
    expect((await linesOf(saved.id)).find((line) => line.bookSupplyId === shop.supplyId)?.netSellingAmountPaise).toBe(19800)

    fireEvent.click(await screen.findByRole('button', { name: 'Open bill A · 12' }))
    const dialog = await screen.findByRole('dialog', { name: 'Bill A · 12' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Edit bill' }))
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
    const again = screen.getByRole('region', { name: 'Bill' })
    expect(within(again).getByRole('button', { name: 'No discount on Test Book' }).getAttribute('aria-pressed')).toBe('true')
  })
})
