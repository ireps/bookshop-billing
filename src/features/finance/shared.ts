import type { Dispatch, SetStateAction } from 'react'
import type { EntityEnvelope } from '../../types/domain'

export type Rec<K extends EntityEnvelope['type']> = Extract<EntityEnvelope, { type: K }>

export const money = (paise: number) => `₹${(paise / 100).toFixed(2)}`

/** What every tab needs: the Toast setters, the fair filter and a way to reload after a save. */
export interface TabProps {
  fairId: string
  refresh: () => Promise<void>
  setMessage: Dispatch<SetStateAction<string>>
  setError: Dispatch<SetStateAction<string>>
}

/** Audit entries for one record, newest first. */
export function auditsFor(auditLogs: Rec<'AuditLog'>[], entityType: string, entityId: string, operations: string[]) {
  return auditLogs
    .filter((audit) => audit.entityType === entityType && audit.entityId === entityId && operations.includes(audit.operation))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
}
