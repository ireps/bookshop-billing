import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import AlphabetFilter from '../../components/AlphabetFilter'
import DeleteButton from '../../components/DeleteButton'
import Field from '../../components/Field'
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
  businessDate: todayLocal(), category: 'stall', amount: '', paymentMode: 'cash', chargeType: 'overhead', partnerId: '', reason: '', notes: '',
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

  async function save(values: ExpenseOutput) {
    setError(''); setMessage('')
    if (!editing && !fairId) return setError('Select a fair')
    try {
      const input = {
        fairId: editing?.fairId ?? fairId,
        category: values.category, businessDate: values.businessDate,
        amountPaise: values.amountPaise, paymentMode: values.paymentMode,
        paidBy: editing?.paidBy ?? 'OnlyCartoons', partnerId: values.partnerId,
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
      paymentMode: expense.paymentMode, chargeType: expense.chargeType, partnerId: expense.partnerId ?? '',
      reason: expense.reason, notes: expense.notes,
    })
  }

  function cancelEdit() {
    setEditing(null)
    setCorrectionReason('')
    reset({ ...getValues(), amount: '', reason: '', notes: '' })
  }

  const shown = expenses.filter((expense) => !fairId || expense.fairId === fairId)
  const sortedPartners = sortByName(partners, (partner) => partner.name)
  return <>
    <form className="panel form-grid" noValidate onSubmit={(event) => { void handleSubmit(save)(event) }}><h2>{editing ? 'Edit expense' : 'Add expense'}</h2>
      <Field label="Date" error={errors.businessDate?.message}><input type="date" {...register('businessDate')} /></Field>
      <Field label="Category" error={errors.category?.message}><select {...register('category')}><option value="electricity">Electricity</option><option value="food">Food</option><option value="miscellaneous">Miscellaneous</option><option value="packaging">Packaging</option><option value="printing">Printing</option><option value="stall">Stall rent</option><option value="transport">Transport</option></select></Field>
      <Field label="Amount in rupees" error={errors.amount?.message}><input type="number" min="0.01" step="0.01" {...register('amount')} /></Field>
      <Field label="Payment method" error={errors.paymentMode?.message}><select {...register('paymentMode')}><option value="cash">Cash</option><option value="online">Online</option></select></Field>
      <Field label="Charge type" error={errors.chargeType?.message}><select {...register('chargeType')}><option value="overhead">Stall overhead</option><option value="partner">Partner-specific</option></select></Field>
      {chargeType === 'partner' && <Field label="Partner" error={errors.partnerId?.message}><select {...register('partnerId')}><option value="">Select partner</option>{sortedPartners.map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></Field>}
      {chargeType === 'partner' && <Field label="Reason required" error={errors.reason?.message}><input {...register('reason')} /></Field>}
      <Field label="Notes" error={errors.notes?.message}><input {...register('notes')} /></Field>
      {editing && <label>Reason for correction<input value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} /></label>}
      <button className="primary" type="submit" disabled={Boolean(editing) && !correctionReason.trim()}>{editing ? 'Save changes' : 'Save expense'}</button>
      {editing && <button className="secondary" type="button" onClick={cancelEdit}>Cancel edit</button>}
    </form>
    <section className="list-panel"><h2>Expense ledger</h2><AlphabetFilter label="Category first letter" value={letter} onChange={setLetter} />
      {sortByName(shown, (expense) => expense.category).filter((expense) => matchesAlphabetFilter(expense.category, letter)).map((expense) => {
        const edits = auditsFor(auditLogs, 'Expense', expense.id, ['expense-edited'])
        return <div className="list-row" key={expense.id}><span><strong>{expense.category}</strong><small>{expense.businessDate} · {money(expense.amountPaise)} · {fairNames.get(expense.fairId) ?? 'Unknown fair'}</small>{edits.map((audit) => <small key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</small>)}</span><button className="secondary" onClick={() => startEdit(expense)}>Edit</button><DeleteButton type="Expense" id={expense.id} name={`${expense.category} expense of ${expense.businessDate}`} onError={setError} onDone={(done) => { if (editing?.id === expense.id) cancelEdit(); setMessage(done); void refresh() }} /></div>
      })}
      {shown.length === 0 && <p>No expenses.</p>}
      {shown.length > 0 && !shown.some((expense) => matchesAlphabetFilter(expense.category, letter)) && <p>No expenses match this letter.</p>}
    </section>
  </>
}
