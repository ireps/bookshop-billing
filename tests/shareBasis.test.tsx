// @vitest-environment happy-dom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/database'
import { useAppStore } from '../src/stores/appStore'
import PartnersAndBooks from '../src/features/partners/Partners'
import { PartnerService } from '../src/services/masterData'
import { SalesService } from '../src/services/transactions'
import { shareLabel } from '../src/domain/shareBasis'
import type { EntityEnvelope } from '../src/types/domain'
import { repository, seedShop, type SeededShop } from './uiSeed'

type Line = Extract<EntityEnvelope, { type: 'SalesLine' }>
let shop: SeededShop

beforeEach(async () => {
  await db.delete()
  await db.open()
  localStorage.clear()
  useAppStore.setState({ destination: 'partners' })
  shop = await seedShop()
})

afterEach(async () => {
  cleanup()
  await new Promise((resolve) => setTimeout(resolve, 20))
})

async function useSalePrice(partnerId = shop.creatorId) {
  const partners = new PartnerService(repository)
  const partner = (await partners.list()).find((item) => item.id === partnerId)!
  await partners.update({ ...partner, shareBasis: 'sale' }, 'Share on sale price')
}

const sellTestBook = (billNumber: string, extra: Record<string, unknown> = {}) => new SalesService(repository).saveSale({
  fairId: shop.fairAId, billBookCode: 'A', billNumber, businessDate: '2026-12-20', paymentMode: 'cash',
  lines: [{ bookSupplyId: shop.supplyId, quantity: 1, mrpUnitPaise: 22000, saleUnitPaise: 19800 }], ...extra,
})

async function linesOf(billNumber: string) {
  const bill = (await repository.getAll('SalesBill') as Extract<EntityEnvelope, { type: 'SalesBill' }>[]).find((item) => item.billNumber === billNumber && item.fairId === shop.fairAId)!
  return { bill, lines: (await repository.getAll('SalesLine') as Line[]).filter((line) => line.billId === bill.id) }
}

describe('OnlyCartoons share on MRP or on the sale price', () => {
  it('takes the share on MRP by default', async () => {
    await sellTestBook('12')
    const [line] = (await linesOf('12')).lines
    // 50% of ₹220 MRP.
    expect(line.storeShareEntitlementPaise).toBe(11000)
    expect(line.partnerEarningsPaise).toBe(8800)
    expect(line.shareBasisSnapshot).toBeUndefined()
  })

  it('takes the share on the sale price for a partner set to sale price', async () => {
    await useSalePrice()
    await sellTestBook('12')
    const [line] = (await linesOf('12')).lines
    // 50% of ₹198 sale price.
    expect(line.storeShareEntitlementPaise).toBe(9900)
    expect(line.partnerEarningsPaise).toBe(9900)
    expect(line.discountShortfallPaise).toBe(0)
    expect(line.shareBasisSnapshot).toBe('sale')
  })

  it('an edited bill keeps the basis it was sold at', async () => {
    await sellTestBook('12')
    await useSalePrice()
    const { bill } = await linesOf('12')
    await sellTestBook('12', { editingBillId: bill.id, correctionReason: 'Recheck' })
    const [line] = (await linesOf('12')).lines
    expect(line.storeShareEntitlementPaise).toBe(11000)
    // A new bill uses the new basis.
    await sellTestBook('13')
    expect((await linesOf('13')).lines[0].storeShareEntitlementPaise).toBe(9900)
  })

  it('a return takes back the partner’s earnings worked out on the sale price', async () => {
    await useSalePrice()
    await sellTestBook('12')
    const { bill, lines } = await linesOf('12')
    const returned = await new SalesService(repository).returnBooks({ billId: bill.id, businessDate: '2026-12-20', items: [{ salesLineId: lines[0].id, quantity: 1 }], refundMode: 'cash', reason: 'Back' })
    expect(returned.lines[0].partnerEarningsReversalPaise).toBe(9900)
  })

  it('labels the share with its basis', () => {
    expect(shareLabel({ defaultStoreShareBps: 3000 })).toBe('30% of MRP')
    expect(shareLabel({ defaultStoreShareBps: 5000, shareBasis: 'sale' })).toBe('50% of sale price')
  })

  it('is set on the partner’s page, with a reason because it changes money', async () => {
    render(<PartnersAndBooks />)
    fireEvent.click(await screen.findByRole('button', { name: 'Open Creator One' }))
    fireEvent.click(within(await screen.findByRole('group', { name: 'Partner page sections' })).getByRole('button', { name: 'Details & prices' }))
    const details = await screen.findByRole('region', { name: 'Details' })
    fireEvent.click(within(details).getByRole('button', { name: 'Edit details' }))
    const basis = within(details).getByLabelText('OnlyCartoons share is taken on') as HTMLSelectElement
    expect(basis.value).toBe('mrp')
    fireEvent.change(basis, { target: { value: 'sale' } })
    fireEvent.click(within(details).getByRole('button', { name: 'Save details' }))
    expect(await within(details).findByText('Give a reason for changing the share')).toBeTruthy()
    fireEvent.change(within(details).getByLabelText('Reason for changing the share'), { target: { value: 'Agreed 50% of sale value' } })
    fireEvent.click(within(details).getByRole('button', { name: 'Save details' }))
    await waitFor(async () => {
      const partner = (await new PartnerService(repository).list()).find((item) => item.id === shop.creatorId)!
      expect(partner.shareBasis).toBe('sale')
    })
    expect((await screen.findAllByText(/50% of sale price/)).length).toBeGreaterThan(0)
  })
})
