import { sortByName } from '../../domain/alphabetFilter'
import type { Fair } from './types'

interface PageHeaderProps {
  editingBillId?: string
  view: 'catalog' | 'cart'
  billNumber: string
  canCreateBillBook: boolean
  onNewBill: () => void
  onToggleBillBookForm: () => void
}

export function SalePageHeader({ editingBillId, view, billNumber, canCreateBillBook, onNewBill, onToggleBillBookForm }: PageHeaderProps) {
  return <header className="page-header sale-page-header">
    <div>
      <p className="eyebrow">{editingBillId ? 'Edit saved bill' : view === 'catalog' ? 'Tap a book tile to add it' : 'Review your selections'}</p>
      <h1>{editingBillId ? `Bill ${billNumber}` : view === 'cart' ? 'Your cart' : 'New sale'}</h1>
    </div>
    <div className="sale-header-actions">
      <button className="secondary" onClick={onNewBill}>New bill</button>
      <button className="secondary" disabled={!canCreateBillBook} onClick={onToggleBillBookForm}>New bill book</button>
    </div>
  </header>
}

interface DetailsProps {
  fairId: string
  fairOptions: Fair[]
  billBook: string
  billBooks: string[]
  billNumber: string
  date: string
  onFairChange: (fairId: string) => void
  onBillBookChange: (billBook: string) => void
  onBillNumberChange: (billNumber: string) => void
  onDateChange: (date: string) => void
}

export function SaleDetails({ fairId, fairOptions, billBook, billBooks, billNumber, date, onFairChange, onBillBookChange, onBillNumberChange, onDateChange }: DetailsProps) {
  return <section className="panel sale-header">
    <label>Fair<select value={fairId} onChange={(event) => onFairChange(event.target.value)}><option value="">Select fair</option>{fairOptions.map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></label>
    <label>Bill book<select value={billBook} onChange={(event) => onBillBookChange(event.target.value)}>{sortByName(billBooks, (book) => book).map((book) => <option key={book} value={book}>{book}</option>)}</select></label>
    <label>Bill number<input inputMode="numeric" value={billNumber} onChange={(event) => onBillNumberChange(event.target.value)} /></label>
    <label>Sale date<input type="date" value={date} onChange={(event) => onDateChange(event.target.value)} /></label>
  </section>
}
