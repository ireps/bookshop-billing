import type { EntityEnvelope } from '../types/domain'
type BookSupply = Extract<EntityEnvelope, { type: 'BookSupply' }>
export interface LowStockItem { supply: BookSupply; quantity: number; threshold: number }
export function lowStockItems(_stock: Record<string, number>, _supplies: BookSupply[], _defaultThreshold: number): LowStockItem[] { throw new Error('Not implemented') }
export function groupByPartner(_items: LowStockItem[]): Record<string, LowStockItem[]> { throw new Error('Not implemented') }
