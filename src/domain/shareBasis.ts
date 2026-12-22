/**
 * What the OnlyCartoons share is taken on. 'mrp' (the default): the share is a % of the book's MRP and the partner
 * gets the rest of the sale price. 'sale': the share is a % of the price the book actually sold for.
 */
export type ShareBasis = 'mrp' | 'sale'

export const SHARE_BASIS_TEXT: Record<ShareBasis, string> = { mrp: 'MRP', sale: 'sale price' }

/** "50% of MRP" or "50% of sale price". */
export function shareLabel(partner: { defaultStoreShareBps: number; shareBasis?: ShareBasis }) {
  return `${partner.defaultStoreShareBps / 100}% of ${SHARE_BASIS_TEXT[partner.shareBasis ?? 'mrp']}`
}

/** OnlyCartoons' share of one line on the sale price: the partner gets the rest, so there is never a shortfall. */
export function saleShareLine(allocatedSellingPaise: number, storeShareBps: number) {
  const storeShareEntitlementPaise = Math.round(allocatedSellingPaise * storeShareBps / 10_000)
  return {
    storeShareEntitlementPaise,
    partnerEarningsPaise: allocatedSellingPaise - storeShareEntitlementPaise,
    storeRetainedPaise: storeShareEntitlementPaise,
    discountShortfallPaise: 0,
  }
}

/** The supplier gets a fixed amount for the line, whatever it sold for; OnlyCartoons keeps the rest (less, if sold below it). */
export function fixedShareLine(allocatedSellingPaise: number, partnerPaise: number) {
  return {
    storeShareEntitlementPaise: allocatedSellingPaise - partnerPaise,
    partnerEarningsPaise: partnerPaise,
    storeRetainedPaise: allocatedSellingPaise - partnerPaise,
    discountShortfallPaise: 0,
  }
}
