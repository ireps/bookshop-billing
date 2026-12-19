import { describe, expect, it } from 'vitest'
import { largestRemainderAllocation, mrpShare, mrpSaleLine } from '../src/domain/pricing'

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
})
