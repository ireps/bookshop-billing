import { useMemo } from 'react'
import { money, type AuditLog, type SalesBill } from './types'

interface Props {
  bills: SalesBill[]
  audits: AuditLog[]
  onEdit: (bill: SalesBill) => void
  onVoid: (bill: SalesBill) => void
}

export default function RecentBills({ bills, audits, onEdit, onVoid }: Props) {
  // Edit history per bill, newest first.
  const editsByBill = useMemo(() => {
    const grouped = new Map<string, AuditLog[]>()
    for (const audit of audits) {
      if (audit.entityType !== 'SalesBill' || audit.operation !== 'sales-bill-edited') continue
      grouped.set(audit.entityId, [...(grouped.get(audit.entityId) ?? []), audit])
    }
    for (const list of grouped.values()) list.sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    return grouped
  }, [audits])

  return <section className="list-panel">
    <h2>Recent bills</h2>
    {bills.slice(0, 15).map((bill) => <div className="list-row bill-row" key={bill.id}>
      <div><strong>{bill.billBookCode} · {bill.billNumber}</strong><small>{bill.businessDate} · {money(bill.netSalePaise)} · {bill.status}</small>{(editsByBill.get(bill.id) ?? []).map((audit) => <small key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</small>)}</div>
      {bill.status === 'posted' && <div className="bill-actions"><button className="secondary" onClick={() => onEdit(bill)}>Edit</button><button className="secondary" onClick={() => onVoid(bill)}>Void</button></div>}
    </div>)}
    {bills.length === 0 && <p>No bills recorded for this fair yet.</p>}
  </section>
}
