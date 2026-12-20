import type { Audit } from './usePartnersData'

/** The "Edited <date> · <reason>" lines under a record, newest first. */
export default function EditHistory({ audits, entityType, entityId }: { audits: Audit[]; entityType: string; entityId: string }) {
  return <>{audits
    .filter((audit) => audit.entityType === entityType && audit.entityId === entityId && audit.operation === `${entityType.toLowerCase()}-edited`)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .map((audit) => <p className="text-sm text-muted-foreground" key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</p>)}</>
}
