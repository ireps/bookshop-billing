import { useMemo } from 'react'
import RowMenu, { MenuItem } from '../../components/RowMenu'
import { Button } from '../../components/ui/button'
import { StatusBadge } from '../../components/ui/badge'
import { ReviewBadge, type ReviewKind } from '../../components/ReviewDialogs'
import { Card, CardHeader, CardTitle } from '../../components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { money, type AuditLog, type SalesBill } from './types'

interface Props {
  bills: SalesBill[]
  audits: AuditLog[]
  onEdit: (bill: SalesBill) => void
  onVoid: (bill: SalesBill) => void
  onFlag: (bill: SalesBill, kind: ReviewKind) => void
  /** True while a new bill has books in it: editing another bill would throw them away. */
  editBlocked?: boolean
}

export default function RecentBills({ bills, audits, onEdit, onVoid, onFlag, editBlocked = false }: Props) {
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

  return <Card>
    <CardHeader><CardTitle>Recent bills</CardTitle></CardHeader>
    {bills.length === 0 ? <p className="text-sm text-muted-foreground">No bills recorded for this fair yet.</p> : <Table>
      <TableHeader><TableRow><TableHead>Bill</TableHead><TableHead className="text-right">Amount</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
      <TableBody>{bills.slice(0, 15).map((bill) => <TableRow className="bill-row" key={bill.id}>
        <TableCell className="whitespace-normal"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><strong className="font-medium">{bill.billBookCode} · {bill.billNumber}</strong><span className="text-sm text-muted-foreground">{bill.businessDate}</span>{bill.status !== 'posted' && <StatusBadge status={bill.status} />}{bill.review && <ReviewBadge review={bill.review} />}</div>
          {(editsByBill.get(bill.id) ?? []).map((audit) => <p key={audit.id} className="text-sm text-muted-foreground">Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</p>)}</TableCell>
        <TableCell className="text-right tabular-nums">{money(bill.netSalePaise)}</TableCell>
        <TableCell className="text-right whitespace-nowrap">
          {bill.status === 'posted' && <><Button size="sm" variant="outline" disabled={editBlocked} title={editBlocked ? 'Save or clear the bill you are making first' : undefined} onClick={() => onEdit(bill)}>Edit</Button>{' '}</>}
          <RowMenu label={`bill ${bill.billBookCode} · ${bill.billNumber}`}>
            {!bill.review && <MenuItem onClick={() => onFlag(bill, 'review')}>Flag for review</MenuItem>}
            {!bill.review && <MenuItem onClick={() => onFlag(bill, 'pending')}>Mark as pending</MenuItem>}
            {bill.status === 'posted' && <MenuItem onClick={() => onVoid(bill)}>Void</MenuItem>}
          </RowMenu>
        </TableCell>
      </TableRow>)}</TableBody>
    </Table>}
  </Card>
}
