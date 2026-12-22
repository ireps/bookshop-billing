import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import AlphabetFilter from '../../components/AlphabetFilter'
import DeleteButton from '../../components/DeleteButton'
import Field, { FormGrid } from '../../components/Field'
import RowMenu from '../../components/RowMenu'
import { FilterBar } from '../../components/SearchBox'
import { Button } from '../../components/ui/button'
import { Card, CardFooter, CardHeader, CardTitle } from '../../components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { matchesAlphabetFilter, sortByName } from '../../domain/alphabetFilter'
import { todayLocal } from '../../domain/dates'
import { expenseFormSchema } from '../../forms/schemas'
import { repository } from '../../db/localRepository'
import { ExpenseService } from '../../services/finance'
import type { FinanceData } from './useFinanceData'
import { auditsFor, money, type Rec, type TabProps } from './shared'

type ExpenseInput = z.input<typeof expenseFormSchema>
type ExpenseOutput = z.output<typeof expenseFormSchema>

const blankExpense = (): ExpenseInput => ({
  businessDate: todayLocal(), category: 'stall', amount: '', paymentMode: 'cash', paidByPartnerId: '', chargeType: 'overhead', partnerId: '', reason: '', notes: '',
})

interface Props extends TabProps {
  data: Pick<FinanceData, 'expenses' | 'partners' | 'auditLogs' | 'fairNames'>
}

export default function ExpensesTab({ data, fairId, refresh, setMessage, setError }: Props) {
  const { expenses, partners, auditLogs, fairNames } = data
  const [editing, setEditing] = useState<Rec<'Expense'> | null>(null)
  const [correctionReason, setCorrectionReason] = useState('')
  const [letter, setLetter] = useState('')
  const { register, handleSubmit, reset, getValues, control, formState: { errors } } = useForm<ExpenseInput, unknown, ExpenseOutput>({
    resolver: zodResolver(expenseFormSchema), defaultValues: blankExpense(),
  })
  const chargeType = useWatch({ control, name: 'chargeType' })
  const paidByPartnerId = useWatch({ control, name: 'paidByPartnerId' })

  async function save(values: ExpenseOutput) {
    setError(''); setMessage('')
    if (!editing && !fairId) return setError('Select a fair')
    const payer = values.paidByPartnerId ? partners.find((partner) => partner.id === values.paidByPartnerId) : undefined
    try {
      const input = {
        fairId: editing?.fairId ?? fairId,
        category: values.category, businessDate: values.businessDate,
        amountPaise: values.amountPaise, paymentMode: values.paymentMode,
        paidBy: payer ? payer.name : 'OnlyCartoons', paidByPartnerId: payer?.id, partnerId: values.partnerId,
        chargeType: values.chargeType, reason: values.reason, notes: values.notes,
      }
      if (editing) await new ExpenseService(repository).update(editing.id, input, correctionReason)
      else await new ExpenseService(repository).create(input)
      setEditing(null); setCorrectionReason('')
      reset({ ...getValues(), amount: '', reason: '', notes: '' })
      setMessage(editing ? 'Expense updated.' : 'Expense saved.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Expense could not be saved') }
  }

  function startEdit(expense: Rec<'Expense'>) {
    setEditing(expense)
    setCorrectionReason('')
    reset({
      businessDate: expense.businessDate, category: expense.category, amount: (expense.amountPaise / 100).toFixed(2),
      paymentMode: expense.paymentMode, paidByPartnerId: expense.paidByPartnerId ?? '', chargeType: expense.chargeType, partnerId: expense.partnerId ?? '',
      reason: expense.reason, notes: expense.notes,
    })
  }

  function cancelEdit() {
    setEditing(null)
    setCorrectionReason('')
    reset({ ...getValues(), amount: '', reason: '', notes: '' })
  }

  const shown = expenses.filter((expense) => !fairId || expense.fairId === fairId)
  const visible = sortByName(shown, (expense) => expense.category).filter((expense) => matchesAlphabetFilter(expense.category, letter))
  const sortedPartners = sortByName(partners, (partner) => partner.name)
  // Members, plus whoever already paid an expense being edited even if no longer a member.
  const payers = sortedPartners.filter((partner) => partner.member || partner.id === editing?.paidByPartnerId)
  return <>
    <FilterBar><AlphabetFilter label="Category first letter" value={letter} onChange={setLetter} /></FilterBar>
    <form noValidate onSubmit={(event) => { void handleSubmit(save)(event) }}>
      <Card>
        <CardHeader><CardTitle>{editing ? 'Edit expense' : 'Add expense'}</CardTitle></CardHeader>
        <FormGrid>
          <Field label="Date" error={errors.businessDate?.message}><input type="date" {...register('businessDate')} /></Field>
          <Field label="Category" error={errors.category?.message}><select {...register('category')}><option value="electricity">Electricity</option><option value="food">Food</option><option value="miscellaneous">Miscellaneous</option><option value="packaging">Packaging</option><option value="printing">Printing</option><option value="stall">Stall rent</option><option value="transport">Transport</option></select></Field>
          <Field label="Amount in rupees" error={errors.amount?.message}><input type="number" min="0.01" step="0.01" {...register('amount')} /></Field>
          <Field label="Paid by" hint={paidByPartnerId ? 'Not taken from the shop’s cash or online. Paid back to them in the profit split.' : payers.length === 0 ? 'Mark the members in Partners to record a member paying.' : undefined}>
            <select {...register('paidByPartnerId')}><option value="">OnlyCartoons (shop money)</option>{payers.map((partner) => <option value={partner.id} key={partner.id}>{partner.name} (own money)</option>)}</select>
          </Field>
          {!paidByPartnerId && <Field label="Payment method" error={errors.paymentMode?.message}><select {...register('paymentMode')}><option value="cash">Cash</option><option value="online">Online</option></select></Field>}
          <Field label="Charge type" error={errors.chargeType?.message}><select {...register('chargeType')}><option value="overhead">Stall overhead</option><option value="partner">Partner-specific</option></select></Field>
          {chargeType === 'partner' && <Field label="Partner" error={errors.partnerId?.message}><select {...register('partnerId')}><option value="">Select partner</option>{sortedPartners.map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></Field>}
          {chargeType === 'partner' && <Field label="Reason required" error={errors.reason?.message}><input {...register('reason')} /></Field>}
          <Field label="Notes" error={errors.notes?.message}><input {...register('notes')} /></Field>
          {editing && <Field label="Reason for correction"><input value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} /></Field>}
        </FormGrid>
        <CardFooter>
          {editing && <Button variant="outline" onClick={cancelEdit}>Cancel edit</Button>}
          <Button type="submit" disabled={Boolean(editing) && !correctionReason.trim()}>{editing ? 'Save changes' : 'Save expense'}</Button>
        </CardFooter>
      </Card>
    </form>
    <Card>
      <CardHeader><CardTitle>Expense ledger</CardTitle></CardHeader>
      {visible.length > 0 && <Table>
        <TableHeader><TableRow><TableHead>Expense</TableHead><TableHead>Date</TableHead><TableHead>Fair</TableHead><TableHead className="text-right">Amount</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
        <TableBody>{visible.map((expense) => {
          const edits = auditsFor(auditLogs, 'Expense', expense.id, ['expense-edited'])
          const name = `${expense.category} expense of ${expense.businessDate}`
          return <TableRow key={expense.id}>
            <TableCell><span className="font-medium capitalize">{expense.category}</span>
              {expense.paidByPartnerId && <span className="block text-xs text-muted-foreground">Paid by {expense.paidBy}</span>}
              {edits.map((audit) => <span key={audit.id} className="block text-xs text-muted-foreground">Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</span>)}</TableCell>
            <TableCell className="whitespace-nowrap">{expense.businessDate}</TableCell>
            <TableCell>{fairNames.get(expense.fairId) ?? 'Unknown fair'}</TableCell>
            <TableCell className="text-right tabular-nums">{money(expense.amountPaise)}</TableCell>
            <TableCell className="text-right whitespace-nowrap">
              <div className="flex items-center justify-end gap-1">
                <Button size="sm" variant="outline" onClick={() => startEdit(expense)}>Edit</Button>
                <RowMenu label={name}>
                  <DeleteButton as="menu" type="Expense" id={expense.id} name={name} onError={setError} onDone={(done) => { if (editing?.id === expense.id) cancelEdit(); setMessage(done); void refresh() }} />
                </RowMenu>
              </div>
            </TableCell>
          </TableRow>
        })}</TableBody>
      </Table>}
      {shown.length === 0 && <p className="text-sm text-muted-foreground">No expenses.</p>}
      {shown.length > 0 && visible.length === 0 && <p className="text-sm text-muted-foreground">No expenses match this letter.</p>}
    </Card>
  </>
}
