// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import { BookService } from '../src/services/masterData'
import { todayLocal } from '../src/domain/dates'
import Sales from '../src/features/Sales'
import { repository, seedShop, type SeededShop } from './uiSeed'

let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  window.location.hash = ''
  useAppStore.setState({ destination: 'sales', inventoryTab: 'receive', storageProtection: 'checking', lastBackupAt: null, billToEdit: null })
  shop = await seedShop()
  localStorage.setItem('onlycartoons.currentFair', shop.fairAId)
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

const bill = () => screen.getByRole('region', { name: 'Bill' })
const price = () => within(bill()).getByLabelText('Price of Test Book (₹ each)') as HTMLInputElement
async function openTill() {
  render(<Sales />)
  await waitFor(() => expect((screen.getByLabelText('Bill number') as HTMLInputElement).value).toBe('12'))
}
const newPrice = (effectiveDate: string) => new BookService(repository).updateSupply({
  supplyId: shop.supplyId, bookId: shop.bookId, settlementPartnerId: shop.creatorId,
  mrpPaise: 25000, salePricePaise: 22500, priceEffectiveDate: effectiveDate, correctionReason: 'New print run',
})

describe('Changed prices reach the till', () => {
  it('an unsaved bill kept on the iPad picks up a price changed since', async () => {
    await openTill()
    fireEvent.click(await screen.findByRole('button', { name: 'Add Test Book to the bill' }))
    expect(price().value).toBe('198.00')
    cleanup()
    await newPrice(todayLocal())
    render(<Sales />)
    await waitFor(() => expect(price().value).toBe('225.00'))
  })

  it('a price typed by hand on the unsaved bill is kept', async () => {
    await openTill()
    fireEvent.click(await screen.findByRole('button', { name: 'Add Test Book to the bill' }))
    fireEvent.change(price(), { target: { value: '150' } })
    fireEvent.blur(price())
    cleanup()
    await newPrice(todayLocal())
    render(<Sales />)
    await waitFor(() => expect(price().value).toBe('150.00'))
  })

  it('a parked bill picks up the price in effect on its date when resumed', async () => {
    await openTill()
    fireEvent.click(await screen.findByRole('button', { name: 'Add Test Book to the bill' }))
    fireEvent.click(within(bill()).getByRole('button', { name: 'Park bill' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Park bill' }))
    await screen.findByText(/parked\. Next/)
    await newPrice(todayLocal())
    cleanup()
    render(<Sales />)
    fireEvent.click(await screen.findByRole('button', { name: /^Resume bill A · 12/ }))
    await waitFor(() => expect(price().value).toBe('225.00'))
  })

  it('a backdated bill uses the old price, and says from when the new one applies', async () => {
    await newPrice('2026-12-20')
    await openTill()
    fireEvent.change(screen.getByLabelText('Sale date'), { target: { value: '2026-12-19' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Add Test Book to the bill' }))
    expect(price().value).toBe('198.00')
    expect(within(bill()).getByText('New price ₹225.00 from 2026-12-20')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Sale date'), { target: { value: '2026-12-20' } })
    await waitFor(() => expect(price().value).toBe('225.00'))
    expect(within(bill()).queryByText(/New price/)).toBeNull()
  })
})
