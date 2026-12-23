// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { ComboPackService } from '../src/services/comboPacks'
import { SalesService } from '../src/services/transactions'
import Sales from '../src/features/Sales'
import { repository, seedShop, type SeededShop } from './uiSeed'
import type { EntityEnvelope } from '../src/types/domain'

type Rec<K extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: K }>
let shop: SeededShop
let packId: string

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  window.location.hash = ''
  shop = await seedShop()
  localStorage.setItem('onlycartoons.currentFair', shop.fairAId)
  packId = (await new ComboPackService(repository).create({
    name: 'Duo', pricePaise: 40000, active: true,
    items: [
      { bookSupplyId: shop.supplyId, packShareBps: 5000, storeShareBps: 4000 },
      { bookSupplyId: shop.publisherSupplyId, packShareBps: 5000, storeShareBps: 2000 },
    ],
  })).id
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

const linesOf = async (number: string) => {
  const bill = ((await repository.getAll('SalesBill')) as Rec<'SalesBill'>[]).find((item) => item.billNumber === number)!
  return { bill, lines: ((await repository.getAll('SalesLine')) as Rec<'SalesLine'>[]).filter((line) => line.billId === bill.id) }
}
const sale = (packs: { comboPackId: string; quantity: number; pricePaise?: number }[]) => new SalesService(repository).saveSale({
  fairId: shop.fairAId, billBookCode: 'A', billNumber: '12', businessDate: '2026-12-20', lines: [], packs, paymentMode: 'cash',
})

describe('Combo pack price on a bill (service)', () => {
  it('a pack can be sold at a different price on this bill, split between its books by their pack shares', async () => {
    await sale([{ comboPackId: packId, quantity: 2, pricePaise: 35000 }])
    const { bill, lines } = await linesOf('12')
    expect(bill.netSalePaise).toBe(70000)
    expect(lines.reduce((sum, line) => sum + line.netSellingAmountPaise, 0)).toBe(70000)
    expect(lines.every((line) => line.comboPackPricePaise === 35000)).toBe(true)
    // The saved pack itself keeps its price.
    expect(((await repository.getAll('ComboPack')) as Rec<'ComboPack'>[])[0].pricePaise).toBe(40000)
  })

  it('refuses a pack price above the books’ total MRP, or below zero', async () => {
    await expect(sale([{ comboPackId: packId, quantity: 1, pricePaise: 52001 }])).rejects.toThrow(/MRP/)
    await expect(sale([{ comboPackId: packId, quantity: 1, pricePaise: -1 }])).rejects.toThrow(/price/i)
  })
})

describe('Combo pack price on a bill (till)', () => {
  it('the pack in the bill has a price box; the changed price is saved and can be put back', async () => {
    render(<Sales />)
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
    fireEvent.click(await screen.findByRole('button', { name: 'Add Duo combo pack' }))
    const bill = screen.getByRole('region', { name: 'Bill' })
    const price = within(bill).getByLabelText('Price of Duo (₹ each)') as HTMLInputElement
    expect(price.value).toBe('400.00')
    fireEvent.change(price, { target: { value: '600' } })
    expect(await within(bill).findByText(/can’t be more than the books’ MRP/)).toBeTruthy()
    fireEvent.change(price, { target: { value: '350' } })
    expect(within(bill).getByText(/Pack price ₹400.00/)).toBeTruthy()
    fireEvent.click(within(bill).getByRole('button', { name: 'Use pack price' }))
    expect((within(bill).getByLabelText('Price of Duo (₹ each)') as HTMLInputElement).value).toBe('400.00')
    fireEvent.change(within(bill).getByLabelText('Price of Duo (₹ each)'), { target: { value: '350' } })
    fireEvent.click(within(bill).getByRole('button', { name: 'Save bill · ₹350.00' }))
    await waitFor(async () => expect((await linesOf('12').catch(() => undefined))?.bill.netSalePaise).toBe(35000))
  })

  it('editing that bill shows the price it was sold at', async () => {
    await sale([{ comboPackId: packId, quantity: 1, pricePaise: 35000 }])
    render(<Sales />)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit last bill' }))
    const bill = screen.getByRole('region', { name: 'Bill' })
    await waitFor(() => expect((within(bill).getByLabelText('Price of Duo (₹ each)') as HTMLInputElement).value).toBe('350.00'))
  })
})

describe('Use MRP for a combo pack on the bill', () => {
  it('sets the pack to its books’ total MRP', async () => {
    render(<Sales />)
    await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
    fireEvent.click(await screen.findByRole('button', { name: 'Add Duo combo pack' }))
    const bill = screen.getByRole('region', { name: 'Bill' })
    fireEvent.click(within(bill).getByRole('button', { name: 'Use MRP for Duo' }))
    expect((within(bill).getByLabelText('Price of Duo (₹ each)') as HTMLInputElement).value).toBe('520.00')
    expect(within(bill).queryByRole('button', { name: 'Use MRP for Duo' })).toBeNull()
  })
})
