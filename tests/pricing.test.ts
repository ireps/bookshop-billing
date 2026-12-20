import { describe, expect, it } from 'vitest'
import { largestRemainderAllocation, mrpShare, mrpSaleLine, supplyPriceAtDate } from '../src/domain/pricing'

describe('pricing domain', () => {
  it('calculates MRP share in paise at 50 percent', () => {
    expect(mrpShare(20000, 5000)).toBe(10000)
  })

  it('calculates MRP share in paise at 40 percent', () => {
    expect(mrpShare(20000, 4000)).toBe(8000)
  })

  it('allocates combo paise exactly across weights', () => {
    const allocations = largestRemainderAllocation([20000, 20000, 15000], 45000)
    expect(allocations.reduce((sum, amount) => sum + amount, 0)).toBe(45000)
  })

  it('records a 50 percent partner residual correctly', () => {
    expect(mrpSaleLine(20000, 18000, 5000)).toEqual({
      storeShareEntitlementPaise: 10000,
      partnerEarningsPaise: 8000,
      storeRetainedPaise: 10000,
      discountShortfallPaise: 0,
    })
  })

  it('records a 40 percent partner residual correctly', () => {
    expect(mrpSaleLine(20000, 18000, 4000)).toEqual({
      storeShareEntitlementPaise: 8000,
      partnerEarningsPaise: 10000,
      storeRetainedPaise: 8000,
      discountShortfallPaise: 0,
    })
  })

  it('floors partner earnings and records shortfall for deep discounts', () => {
    expect(mrpSaleLine(20000, 5000, 5000)).toEqual({
      storeShareEntitlementPaise: 10000,
      partnerEarningsPaise: 0,
      storeRetainedPaise: 5000,
      discountShortfallPaise: 5000,
    })
  })

  it('uses the latest MRP and sale price effective on the requested date', () => {
    const supply = {
      type: 'BookSupply' as const, id: 'supply', bookId: 'book', settlementPartnerId: 'partner',
      mrpPaise: 25000, salePricePaise: 22500, storeShareBps: 5000,
      effectiveDate: '2026-12-01', active: true, updatedAt: '',
      priceHistory: [
        { effectiveDate: '2026-12-01', mrpPaise: 20000, salePricePaise: 18000 },
        { effectiveDate: '2026-12-15', mrpPaise: 25000, salePricePaise: 22500 },
      ],
    }

    expect(supplyPriceAtDate(supply, '2026-12-14')).toEqual({ effectiveDate: '2026-12-01', mrpPaise: 20000, salePricePaise: 18000 })
    expect(supplyPriceAtDate(supply, '2026-12-15')).toEqual({ effectiveDate: '2026-12-15', mrpPaise: 25000, salePricePaise: 22500 })
  })
})
