import { changeDue } from '../../domain/cash'
import { money } from './types'
import type { SaleDraft } from './useSaleDraft'

interface Props {
  draft: SaleDraft
  saving: boolean
  onBack: () => void
  onSave: () => void
}

export default function Checkout({ draft, saving, onBack, onSave }: Props) {
  const { paymentMode, net, cash, online, cashReceived, customComboAllocation, editingBillId, correctionReason } = draft
  const cashDuePaise = paymentMode === 'split' ? Math.round(Number(cash || 0) * 100) : net
  const tenderedPaise = Math.round(Number(cashReceived) * 100)
  const tendered = cashReceived.trim() !== '' && Number.isSafeInteger(tenderedPaise) && tenderedPaise >= 0 ? changeDue(tenderedPaise, cashDuePaise) : undefined
  return <section className="checkout-panel">
    <h2>Checkout and review</h2>
    <p>Bill {draft.billBook} · {draft.billNumber} · {draft.date}</p>
    <div className="totals"><span>Total MRP</span><strong>{money(draft.gross)}</strong><span>Customer pays</span><strong>{money(net)}</strong></div>
    <div className="segmented">
      <button className={paymentMode === 'cash' ? 'active' : ''} onClick={() => draft.setPaymentMode('cash')}>Cash</button>
      <button className={paymentMode === 'online' ? 'active' : ''} onClick={() => draft.setPaymentMode('online')}>Online</button>
      <button className={paymentMode === 'split' ? 'active' : ''} onClick={() => draft.setPaymentMode('split')}>Split payment</button>
    </div>
    {paymentMode !== 'online' && <div className="cash-tendered">
      <label>Cash received (₹)<input type="number" min="0" step="0.01" inputMode="decimal" value={cashReceived} onChange={(event) => draft.setCashReceived(event.target.value)} placeholder={money(cashDuePaise)} /></label>
      {tendered && <strong className={tendered.shortPaise ? 'error' : 'success'}>{tendered.shortPaise ? `${money(tendered.shortPaise)} short` : `Change due ${money(tendered.changePaise)}`}</strong>}
    </div>}
    {paymentMode === 'online' && <label>Online reference (optional)<input value={draft.onlineReference} onChange={(event) => draft.setOnlineReference(event.target.value)} /></label>}
    {paymentMode === 'split' && <div className="form-grid">
      <label>Cash amount (₹)<input type="number" min="0" step="0.01" value={cash} onChange={(event) => draft.changeSplitCash(event.target.value)} /></label>
      <label>Online remainder (₹)<input type="number" min="0" step="0.01" value={online} onChange={(event) => draft.setOnline(event.target.value)} /></label>
    </div>}
    <p className="checkout-note">{customComboAllocation ? 'The combo price is split using the agreed per-book percentages. Creator earnings then follow each supply’s stored store-share percentage.' : 'The combo price is allocated by each book’s share of total MRP. Creator earnings follow each supply’s stored store-share percentage.'}</p>
    <div className="checkout-actions"><button className="secondary" onClick={onBack}>Back to cart</button><button className="primary" disabled={saving || (Boolean(editingBillId) && !correctionReason.trim())} onClick={onSave}>{saving ? 'Saving…' : editingBillId ? 'Save bill changes' : 'Save & next bill'}</button></div>
  </section>
}
