import { useEffect, useState } from 'react'
import { BookLink } from '../../components/EntityLinks'
import { Dialog } from '../../components/Dialog'
import { Button } from '../../components/ui/button'
import { StatusBadge } from '../../components/ui/badge'
import { repository } from '../../db/localRepository'
import { SalesService, type BillDetail } from '../../services/transactions'
import { money, type SalesBill } from './types'

const isCash = (mode: string) => mode === 'cash' || mode === 'split-cash'

/** A saved bill, read-only: books, totals, payment and history. Edit loads it into the bill for changes. */
export default function BillViewDialog({ bill, onEdit, onClose, editBlocked }: { bill: SalesBill; onEdit: () => void; onClose: () => void; editBlocked: boolean }) {
  const [detail, setDetail] = useState<BillDetail>()
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    new SalesService(repository).billDetail(bill.id)
      .then((loaded) => { if (!cancelled) setDetail(loaded) })
      .catch((caught) => { if (!cancelled) setError(caught instanceof Error ? caught.message : 'Bill could not be loaded') })
    return () => { cancelled = true }
  }, [bill.id])
  const canEdit = bill.status === 'posted' && (detail?.fairOpen ?? true) && (detail?.returns.length ?? 0) === 0
  const short = bill.shortPaidPaise ?? 0
  return <Dialog title={`Bill ${bill.billBookCode} · ${bill.billNumber}`} onClose={onClose}
    description={<span className="flex flex-wrap items-center gap-2">{detail?.fairName ?? ''} · {bill.businessDate} <StatusBadge status={bill.status} /></span>}
    footer={<>
      <Button variant="outline" onClick={onClose}>Close</Button>
      {bill.status === 'posted' && <Button disabled={!canEdit || editBlocked} onClick={onEdit}>Edit bill</Button>}
    </>}>
    {error && <p className="text-sm text-destructive">{error}</p>}
    {detail && <div className="grid gap-3 text-sm">
      <ul className="grid gap-1">{detail.lines.map((item) => <li key={item.line.id} className="flex justify-between gap-3">
        <span><BookLink bookId={item.line.bookId} title={item.title} onOpen={onClose} /> × {item.line.quantity}{item.line.comboPackName ? <span className="text-muted-foreground"> · {item.line.comboPackName}</span> : null}{item.returnedQuantity ? <span className="text-muted-foreground"> · {item.returnedQuantity} returned</span> : null}</span>
        <span className="tabular-nums">{money(item.line.netSellingAmountPaise)}</span>
      </li>)}</ul>
      {(bill.billDiscountPaise ?? 0) > 0 && <div className="flex justify-between border-t pt-2 text-muted-foreground"><span>Discount on total</span><span className="tabular-nums text-success">− {money(bill.billDiscountPaise!)}</span></div>}
      <div className="flex justify-between border-t pt-2 font-medium"><span>Total</span><span className="tabular-nums">{money(bill.netSalePaise)}</span></div>
      {short > 0 && <p className="text-warning">Paid {money(short)} short · store loss</p>}
      {(bill.overPaidPaise ?? 0) > 0 && <p className="text-success">Paid {money(bill.overPaidPaise!)} extra · store gain</p>}
      <p>{detail.payments.length === 0 ? 'No payment (zero total).' : detail.payments.map((payment) => `${isCash(payment.paymentMode) ? 'Cash' : 'Online'} ${money(payment.amountPaise)}`).join(' · ')}</p>
      {detail.audits.length > 1 && <ul className="grid gap-0.5 text-muted-foreground">{detail.audits.filter((audit) => audit.operation !== 'posted').map((audit) => <li key={audit.id}>{audit.createdAt.slice(0, 10)} · {audit.reason || audit.operation}</li>)}</ul>}
      {bill.status === 'posted' && !detail.fairOpen && <p className="text-muted-foreground">{detail.fairName} is closed, so this bill can’t be edited.</p>}
      {bill.status === 'posted' && detail.returns.length > 0 && <p className="text-muted-foreground">Books were returned from this bill, so it can’t be edited.</p>}
      {editBlocked && canEdit && <p className="text-muted-foreground">Save or clear the bill you’re making before editing this one.</p>}
    </div>}
  </Dialog>
}
