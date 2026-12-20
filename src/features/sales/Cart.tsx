import { sortByName } from '../../domain/alphabetFilter'
import { money, type Book } from './types'
import type { SaleDraft } from './useSaleDraft'

interface Props {
  draft: SaleDraft
  booksById: Map<string, Book>
  fairId: string
  onBackToCatalog: () => void
  onCheckout: () => void
}

export default function Cart({ draft, booksById, fairId, onBackToCatalog, onCheckout }: Props) {
  const { lines, combo, customComboAllocation, editingBillId, correctionReason, gross, regularTotal, net, bundleShareTotalBps, receiptCount } = draft
  const title = (supplyBookId: string) => booksById.get(supplyBookId)?.title
  const countLabel = `${receiptCount} ${receiptCount === 1 ? 'book' : 'books'}`
  const cannotCheckout = !fairId || !draft.billNumber || !Number.isSafeInteger(net) || net < 0 || net > regularTotal
    || (combo !== '' && customComboAllocation && bundleShareTotalBps !== 10_000)
    || (Boolean(editingBillId) && !correctionReason.trim())
  return <section className="panel cart-screen">
    <div className="cart-heading"><div><h2>Selected books</h2><small>Bill {draft.billBook} · {draft.billNumber} · {draft.date}</small></div><strong>{countLabel}</strong></div>
    {lines.length === 0 ? <div className="empty-cart"><p>Your cart is empty.</p><button className="secondary" onClick={onBackToCatalog}>Back to books</button></div> : sortByName(lines, (line) => title(line.supply.bookId) ?? '').map((line) => {
      const bookTitle = title(line.supply.bookId)
      return <div className="cart-entry" key={line.supply.id}>
        <div className="cart-row">
          <div><strong>{bookTitle ?? 'Book'}</strong><small>{money(line.saleUnitPaise)} each · {money(line.quantity * line.saleUnitPaise)}</small></div>
          <div className="quantity-control"><button aria-label={`Remove one ${bookTitle}`} onClick={() => draft.changeQuantity(line.supply.id, -1)}>−</button><output>{line.quantity}</output><button aria-label={`Add one ${bookTitle}`} disabled={line.quantity >= draft.limitFor(line.supply.id)} onClick={() => draft.changeQuantity(line.supply.id, 1)}>+</button></div>
          <button className="remove-link" onClick={() => draft.removeLine(line.supply.id)}>Remove</button>
        </div>
        {combo !== '' && customComboAllocation && <div className="bundle-allocation-row">
          <label>{bookTitle ?? 'Book'} pack share (%)<input type="number" min="0" max="100" step="0.01" value={(line.bundleShareBps / 100).toFixed(2)} onChange={(event) => draft.setLineBundleShare(line.supply.id, event.target.value)} /></label>
        </div>}
      </div>
    })}
    {lines.length > 0 && <>
      {editingBillId && <label>Reason for correction<input value={correctionReason} onChange={(event) => draft.setCorrectionReason(event.target.value)} /></label>}
      <div className="totals"><span>Total MRP</span><strong>{money(gross)}</strong><span>Regular sale total</span><strong>{money(regularTotal)}</strong>{combo !== '' && <><span>Extra pack discount</span><strong>{money(Math.max(0, regularTotal - net))}</strong></>}<span>Customer pays</span><strong>{money(net)}</strong></div>
      <label>Combo pack price (optional)<input type="number" min="0" max={regularTotal / 100} step="0.01" value={combo} onChange={(event) => draft.setCombo(event.target.value)} placeholder="Default sale prices apply" /></label>
      {combo !== '' && <>
        <label>Pack allocation<select value={customComboAllocation ? 'custom' : 'mrp'} onChange={(event) => draft.setCustomAllocation(event.target.value === 'custom')}>
          <option value="mrp">Allocate by each book's MRP (default)</option>
          <option value="custom">Set an agreed percentage per book</option>
        </select></label>
        {customComboAllocation && <p className={bundleShareTotalBps === 10_000 ? 'success' : 'error'}>Book percentages: {(bundleShareTotalBps / 100).toFixed(2)}% of 100%</p>}
      </>}
      <div className="cart-screen-actions">
        <button className="secondary" onClick={onBackToCatalog}>Add more books</button>
        <button className="primary" disabled={cannotCheckout} onClick={onCheckout}>Continue to checkout</button>
      </div>
    </>}
  </section>
}
