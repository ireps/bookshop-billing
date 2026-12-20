import type { EntityEnvelope } from '../types/domain'

type BookSupply = Extract<EntityEnvelope, { type: 'BookSupply' }>
export interface LowStockItem { supply: BookSupply; quantity: number; threshold: number }

/**
 * Active supplies stocked at this fair (they have movements in stock) whose quantity is at or below their own
 * low-stock threshold, or the shop default when the supply has none.
 */
export function lowStockItems(stock: Record<string, number>, supplies: BookSupply[], defaultThreshold: number): LowStockItem[] {
  return supplies.flatMap((supply) => {
    if (!supply.active || !(supply.id in stock)) return []
    const quantity = stock[supply.id]
    const threshold = supply.lowStockThreshold ?? defaultThreshold
    return quantity <= threshold ? [{ supply, quantity, threshold }] : []
  })
}

/** Reorder list: low-stock items grouped by the partner who supplies them. */
export function groupByPartner(items: LowStockItem[]): Record<string, LowStockItem[]> {
  const groups: Record<string, LowStockItem[]> = {}
  for (const item of items) (groups[item.supply.settlementPartnerId] ??= []).push(item)
  return groups
}
