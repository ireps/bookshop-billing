import type { EntityEnvelope } from '../types/domain'

export function supplyPriceAtDate(
  supply: Extract<EntityEnvelope, { type: 'BookSupply' }>,
  date: string,
) {
  const prices = supply.priceHistory?.length
    ? supply.priceHistory
    : [{ effectiveDate: supply.effectiveDate, mrpPaise: supply.mrpPaise, salePricePaise: supply.salePricePaise ?? Math.floor(supply.mrpPaise * 0.9) }]
  const applicable = prices
    .filter((price) => price.effectiveDate <= date)
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0]
  return applicable ?? [...prices].sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate))[0]
}

export function mrpShare(grossMrpPaise: number, storeShareBps: number): number {
  if (!Number.isInteger(grossMrpPaise) || grossMrpPaise < 0) throw new Error('MRP must be a non-negative integer paise amount')
  if (!Number.isInteger(storeShareBps) || storeShareBps < 0 || storeShareBps > 10_000) throw new Error('Store share must be between 0 and 10,000 basis points')
  return Math.floor((grossMrpPaise * storeShareBps) / 10_000)
}

export function largestRemainderAllocation(weightsPaise: number[], totalPaise: number): number[] {
  if (weightsPaise.length === 0) return []
  if (weightsPaise.some((weight) => !Number.isInteger(weight) || weight < 0)) throw new Error('Allocation weights must be integer paise amounts')
  if (!Number.isInteger(totalPaise)) throw new Error('Total must be integer paise')
  const weightSum = weightsPaise.reduce((sum, weight) => sum + weight, 0)
  if (weightSum === 0) throw new Error('Allocation weights must total more than zero')
  const exact = weightsPaise.map((weight) => (totalPaise * weight) / weightSum)
  const allocations = exact.map((amount) => Math.floor(amount))
  let remainder = totalPaise - allocations.reduce((sum, amount) => sum + amount, 0)
  const ranked = exact
    .map((amount, index) => ({ index, fraction: amount - Math.floor(amount) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index)
  for (const item of ranked) {
    if (remainder <= 0) break
    allocations[item.index] += 1
    remainder -= 1
  }
  return allocations
}

export function mrpSaleLine(grossMrpPaise: number, allocatedSellingPaise: number, storeShareBps: number) {
  const storeShareEntitlementPaise = mrpShare(grossMrpPaise, storeShareBps)
  if (allocatedSellingPaise < storeShareEntitlementPaise) {
    return {
      storeShareEntitlementPaise,
      partnerEarningsPaise: 0,
      storeRetainedPaise: allocatedSellingPaise,
      discountShortfallPaise: storeShareEntitlementPaise - allocatedSellingPaise,
    }
  }
  const partnerEarningsPaise = allocatedSellingPaise - storeShareEntitlementPaise
  return {
    storeShareEntitlementPaise,
    partnerEarningsPaise,
    storeRetainedPaise: storeShareEntitlementPaise,
    discountShortfallPaise: 0,
  }
}
