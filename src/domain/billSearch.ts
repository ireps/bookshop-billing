import type { EntityEnvelope } from '../types/domain'
type Bill = Extract<EntityEnvelope, { type: 'SalesBill' }>
export function filterBills(_bills: Bill[], _filter: { fairId?: string; date?: string; number?: string }): Bill[] { throw new Error('Not implemented') }
