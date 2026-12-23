// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import { BookService } from '../src/services/masterData'
import { supplyPriceAtDate } from '../src/domain/pricing'
import type { EntityEnvelope } from '../src/types/domain'
import App from '../src/App'
import { repository, seedShop, type SeededShop } from './uiSeed'

const openPrices = (entry: HTMLElement) => { const toggle = within(entry).queryByRole('button', { name: /^Prices for / }); if (toggle?.getAttribute('aria-expanded') === 'false') fireEvent.click(toggle) }

type Supply = Extract<EntityEnvelope, { type: 'BookSupply' }>
const books = new BookService(repository)
let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  window.location.hash = ''
  useAppStore.setState({ destination: 'partners', inventoryTab: 'receive', storageProtection: 'checking', lastBackupAt: null })
  shop = await seedShop()
  localStorage.setItem('onlycartoons.currentFair', shop.fairAId)
  // The book also has a later price, from 20 Dec.
  await books.createSupply({ bookId: shop.bookId, settlementPartnerId: shop.creatorId, mrpPaise: 20000, salePricePaise: 18000, effectiveDate: '2026-12-20', active: true })
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

const supply = async () => (await repository.getAll('BookSupply') as Supply[]).find((item) => item.id === shop.supplyId)!
const dates = async () => ((await supply()).priceHistory ?? []).map((price) => price.effectiveDate)
const edit = (replaceLaterPrices?: boolean) => books.updateSupply({
  supplyId: shop.supplyId, bookId: shop.bookId, settlementPartnerId: shop.creatorId, mrpPaise: 25000, salePricePaise: 22500,
  priceEffectiveDate: '2026-12-15', correctionReason: 'MRP was wrong', replaceLaterPrices,
})

describe('Backdated price changes (service)', () => {
  it('replacing later prices makes the backdated price apply from its date onwards', async () => {
    await edit(true)
    expect(await dates()).toEqual(['2026-01-01', '2026-12-15'])
    expect(supplyPriceAtDate(await supply(), '2026-12-21').salePricePaise).toBe(22500)
    expect(supplyPriceAtDate(await supply(), '2026-12-10').salePricePaise).toBe(19800)
  })

  it('without replacing, later prices stay and the backdated price covers only the gap', async () => {
    await edit(false)
    expect(await dates()).toEqual(['2026-01-01', '2026-12-15', '2026-12-20'])
    expect(supplyPriceAtDate(await supply(), '2026-12-21').salePricePaise).toBe(18000)
  })

  it('adding a price can also replace later prices', async () => {
    await books.createSupply({ bookId: shop.bookId, settlementPartnerId: shop.creatorId, mrpPaise: 25000, salePricePaise: 22500, effectiveDate: '2026-12-15', active: true, replaceLaterPrices: true })
    expect(await dates()).toEqual(['2026-01-01', '2026-12-15'])
  })

  it('replacing later prices works even when the price on that date is already the same', async () => {
    await books.updateSupply({
      supplyId: shop.supplyId, bookId: shop.bookId, settlementPartnerId: shop.creatorId, mrpPaise: 22000, salePricePaise: 19800,
      priceEffectiveDate: '2026-12-15', correctionReason: 'Undo the 20 Dec price', replaceLaterPrices: true,
    })
    expect(supplyPriceAtDate(await supply(), '2026-12-21').salePricePaise).toBe(19800)
  })
})

describe('Backdated price changes (screen)', () => {
  it('offers to replace later prices, on by default', async () => {
    window.location.hash = '#/partners'
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Books & prices' }))
    const entry = (await screen.findByRole('heading', { name: 'Test Book', level: 3 })).closest('.book-entry') as HTMLElement
    openPrices(entry); fireEvent.click(within(entry).getByRole('button', { name: 'Edit price' }))
    fireEvent.change(within(entry).getByLabelText('Price applies from (can be backdated)'), { target: { value: '2026-12-15' } })
    fireEvent.change(within(entry).getByLabelText('MRP (₹)'), { target: { value: '250' } })
    fireEvent.change(within(entry).getByLabelText('Sale price (₹)'), { target: { value: '225' } })
    const replace = within(entry).getByLabelText('Also replace the later price (₹180.00 from 2026-12-20)') as HTMLInputElement
    expect(replace.checked).toBe(true)
    fireEvent.change(within(entry).getByLabelText('Reason for correction'), { target: { value: 'MRP was wrong' } })
    fireEvent.click(within(entry).getByRole('button', { name: 'Save price' }))
    expect(await screen.findByText('Price line updated.')).toBeTruthy()
    await waitFor(async () => expect(await dates()).toEqual(['2026-01-01', '2026-12-15']))
  })
})
