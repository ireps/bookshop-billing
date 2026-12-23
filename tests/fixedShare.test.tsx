// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import App from '../src/App'
import { BookService } from '../src/services/masterData'
import { SalesService } from '../src/services/transactions'
import { ComboPackService } from '../src/services/comboPacks'
import type { EntityEnvelope } from '../src/types/domain'
import { repository, seedShop, type SeededShop } from './uiSeed'

const openPrices = (entry: HTMLElement) => { const toggle = within(entry).queryByRole('button', { name: /^Prices for / }); if (toggle?.getAttribute('aria-expanded') === 'false') fireEvent.click(toggle) }

type Rec<K extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: K }>
let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  shop = await seedShop()
})

afterEach(async () => {
  cleanup()
  window.location.hash = ''
  await new Promise((resolve) => setTimeout(resolve, 20))
})

const supplyOf = async (id = shop.supplyId) => (await repository.getAll('BookSupply') as Rec<'BookSupply'>[]).find((item) => item.id === id)!
async function fixTestBook(paise: number | null) {
  const supply = await supplyOf()
  await new BookService(repository).updateSupply({ supplyId: supply.id, bookId: supply.bookId, settlementPartnerId: supply.settlementPartnerId, mrpPaise: 22000, salePricePaise: 19800,
    priceEffectiveDate: supply.effectiveDate, correctionReason: 'Author wants a fixed amount', partnerFixedPaise: paise })
}
const sell = (billNumber: string, extra: Record<string, unknown> = {}) => new SalesService(repository).saveSale({
  fairId: shop.fairAId, billBookCode: 'A', billNumber, businessDate: '2026-12-20', paymentMode: 'cash',
  lines: [{ bookSupplyId: shop.supplyId, quantity: 2, mrpUnitPaise: 22000, saleUnitPaise: 19800 }], ...extra,
})
const linesOf = async (billNumber: string) => {
  const bill = (await repository.getAll('SalesBill') as Rec<'SalesBill'>[]).find((item) => item.billNumber === billNumber && item.fairId === shop.fairAId)!
  return { bill, lines: (await repository.getAll('SalesLine') as Rec<'SalesLine'>[]).filter((line) => line.billId === bill.id) }
}

describe('A fixed amount per copy for one book', () => {
  it('pays the author the fixed amount per copy whatever the sale price, and OnlyCartoons keeps the rest', async () => {
    await fixTestBook(15000)
    await sell('12')
    const [line] = (await linesOf('12')).lines
    expect(line.partnerEarningsPaise).toBe(30000)
    expect(line.storeShareEntitlementPaise).toBe(39600 - 30000)
    expect(line.discountShortfallPaise).toBe(0)
    expect(line.fixedPartnerUnitPaise).toBe(15000)
  })

  it('only that book: the author’s other books still use their %', async () => {
    await fixTestBook(15000)
    const book = await new BookService(repository).createBook({ title: 'Other Book', creatorPartnerId: shop.creatorId, isbn: '', edition: '', active: true })
    const other = await new BookService(repository).createSupply({ bookId: book.id, settlementPartnerId: shop.creatorId, mrpPaise: 20000, salePricePaise: 20000, effectiveDate: '2026-01-01', active: true })
    const { InventoryService } = await import('../src/services/transactions')
    await new InventoryService(repository).receive(shop.fairAId, '2026-12-19', [{ bookSupplyId: other.id, quantity: 3 }])
    await sell('12', { lines: [{ bookSupplyId: other.id, quantity: 1, mrpUnitPaise: 20000, saleUnitPaise: 20000 }] })
    const [line] = (await linesOf('12')).lines
    expect(line.storeShareEntitlementPaise).toBe(10000)
    expect(line.fixedPartnerUnitPaise).toBeUndefined()
  })

  it('an edited bill keeps how it was sold; clearing the amount goes back to the %', async () => {
    await fixTestBook(15000)
    await sell('12')
    await fixTestBook(null)
    expect((await supplyOf()).partnerFixedPaise).toBeUndefined()
    const { bill } = await linesOf('12')
    await sell('12', { editingBillId: bill.id, correctionReason: 'Recheck' })
    expect((await linesOf('12')).lines[0].partnerEarningsPaise).toBe(30000)
    await sell('13')
    expect((await linesOf('13')).lines[0].partnerEarningsPaise).toBe(39600 - 22000)
  })

  it('applies inside a combo pack too', async () => {
    await fixTestBook(15000)
    const pack = await new ComboPackService(repository).create({ name: 'Duo', pricePaise: 40000, active: true,
      items: [{ bookSupplyId: shop.supplyId, packShareBps: 5000, storeShareBps: 5000, pricePaise: 18000 }, { bookSupplyId: shop.publisherSupplyId, packShareBps: 5000, storeShareBps: 3000, pricePaise: 22000 }] })
    await sell('12', { lines: [], packs: [{ comboPackId: pack.id, quantity: 1 }] })
    const line = (await linesOf('12')).lines.find((item) => item.bookSupplyId === shop.supplyId)!
    expect(line.partnerEarningsPaise).toBe(15000)
    expect(line.storeShareEntitlementPaise).toBe(18000 - 15000)
  })

  it('is set on the book’s price and shown there', async () => {
    window.location.hash = '#/partners'
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Books & prices' }))
    const entry = (await screen.findByRole('heading', { name: 'Test Book', level: 3 })).closest('.book-entry') as HTMLElement
    openPrices(entry); fireEvent.click(within(entry).getByRole('button', { name: 'Edit price' }))
    fireEvent.change(await within(entry).findByLabelText('Fixed amount to the supplier per copy (₹)'), { target: { value: '150' } })
    fireEvent.change(within(entry).getByLabelText('Reason for correction'), { target: { value: 'Author wants ₹150 a copy' } })
    fireEvent.click(within(entry).getByRole('button', { name: 'Save price' }))
    expect(await screen.findByText('Price line updated.')).toBeTruthy()
    await waitFor(async () => expect((await supplyOf()).partnerFixedPaise).toBe(15000))
    expect(await within(entry).findByText(/Creator One gets ₹150.00 per copy/)).toBeTruthy()
  })
})

describe('Fixed amount in the combo pack form', () => {
  it('shows the fixed amount instead of a % box for that book', async () => {
    await fixTestBook(15000)
    window.location.hash = '#/partners'
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Combo packs' }))
    const select = await screen.findByLabelText('Add book') as HTMLSelectElement
    const option = await waitFor(() => { const found = [...select.options].find((item) => item.text.startsWith('Test Book')); if (!found) throw new Error('no option'); return found })
    fireEvent.change(select, { target: { value: option.value } })
    expect(await screen.findByText('Creator One gets ₹150.00 a copy')).toBeTruthy()
    expect(screen.queryByLabelText('OnlyCartoons share for Test Book (%)')).toBeNull()
  })
})

describe('Fixed amount: review fix', () => {
  it('keeps the fixed amount when a duplicate line holding it is merged in', async () => {
    const duplicate: Rec<'BookSupply'> = { ...(await supplyOf()), id: 'dup', partnerFixedPaise: 15000, priceHistory: [{ effectiveDate: '2026-06-01', mrpPaise: 22000, salePricePaise: 19800 }], effectiveDate: '2026-06-01' }
    await repository.put(duplicate, 'dup')
    await new BookService(repository).mergeSupplies(shop.supplyId, 'dup')
    expect((await supplyOf()).partnerFixedPaise).toBe(15000)
  })
})
