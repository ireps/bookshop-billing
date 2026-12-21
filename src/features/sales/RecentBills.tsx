import RowMenu, { MenuItem } from '../../components/RowMenu'
import { StatusBadge } from '../../components/ui/badge'
import { ReviewBadge, type ReviewKind } from '../../components/ReviewDialogs'
import { Card, CardHeader, CardTitle } from '../../components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { money, type SalesBill } from './types'

interface Props {
  bills: SalesBill[]
  /** Tapping a row shows the bill read-only; Edit is there. */
  onOpen: (bill: SalesBill) => void
  onVoid: (bill: SalesBill) => void
  onFlag: (bill: SalesBill, kind: ReviewKind) => void
}

export default function RecentBills({ bills, onOpen, onVoid, onFlag }: Props) {
  return <Card>
    <CardHeader><CardTitle>Recent bills</CardTitle></CardHeader>
    {bills.length === 0 ? <p className="text-sm text-muted-foreground">No bills recorded for this fair yet.</p> : <Table>
      <TableHeader><TableRow><TableHead>Bill</TableHead><TableHead className="text-right">Amount</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
      <TableBody>{bills.slice(0, 15).map((bill) => <TableRow className="bill-row cursor-pointer" key={bill.id} onClick={(event) => { if (!(event.target as HTMLElement).closest('.row-menu')) onOpen(bill) }}>
        <TableCell className="whitespace-normal"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><button type="button" className="min-h-11 cursor-pointer text-left font-medium" aria-label={`Open bill ${bill.billBookCode} · ${bill.billNumber}`} onClick={(event) => { event.stopPropagation(); onOpen(bill) }}>{bill.billBookCode} · {bill.billNumber}</button><span className="text-sm text-muted-foreground">{bill.businessDate}</span>{bill.status !== 'posted' && <StatusBadge status={bill.status} />}{bill.review && <ReviewBadge review={bill.review} />}</div></TableCell>
        <TableCell className="text-right tabular-nums">{money(bill.netSalePaise)}</TableCell>
        <TableCell className="text-right whitespace-nowrap">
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
