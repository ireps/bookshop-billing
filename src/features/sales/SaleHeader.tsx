import { sortByName } from '../../domain/alphabetFilter'
import PageHeader from '../../components/PageHeader'
import Field from '../../components/Field'
import { Button } from '../../components/ui/button'
import { Card } from '../../components/ui/card'
import type { Fair } from './types'

interface PageHeaderProps {
  editingBillId?: string
  billNumber: string
  canCreateBillBook: boolean
  onNewBill: () => void
  onToggleBillBookForm: () => void
}

export function SalePageHeader({ editingBillId, billNumber, canCreateBillBook, onNewBill, onToggleBillBookForm }: PageHeaderProps) {
  return <PageHeader
    title={editingBillId ? `Editing bill ${billNumber}` : 'New sale'}
    description={editingBillId ? 'Change the bill, give a reason, and save' : 'Tap a book to add it to the bill'}
    actions={<>
      <Button variant="outline" onClick={onNewBill}>New bill</Button>
      <Button variant="outline" disabled={!canCreateBillBook} onClick={onToggleBillBookForm}>New bill book</Button>
    </>} />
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
  return <Card className="grid grid-cols-2 gap-3 py-3 md:grid-cols-4">
    <Field label="Fair"><select value={fairId} onChange={(event) => onFairChange(event.target.value)}><option value="">Select fair</option>{fairOptions.map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></Field>
    <Field label="Bill book"><select value={billBook} onChange={(event) => onBillBookChange(event.target.value)}>{sortByName(billBooks, (book) => book).map((book) => <option key={book} value={book}>{book}</option>)}</select></Field>
    <Field label="Bill number"><input inputMode="numeric" value={billNumber} onChange={(event) => onBillNumberChange(event.target.value)} /></Field>
    <Field label="Sale date"><input type="date" value={date} onChange={(event) => onDateChange(event.target.value)} /></Field>
  </Card>
}
