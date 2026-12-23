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
