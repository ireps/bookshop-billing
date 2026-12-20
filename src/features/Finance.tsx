import { useEffect, useState } from 'react'
import { LocalRepository } from '../db/localRepository'
import { FinancialService, ExpenseService, SettlementService, ReconciliationService, FairCloseService, ReportingService } from '../services/finance'
import { BackupService } from '../services/backup'
import type { EntityEnvelope } from '../types/domain'
import AlphabetFilter from '../components/AlphabetFilter'
import { matchesAlphabetFilter, sortByName } from '../domain/alphabetFilter'

export default function Finance(_props: { onLock: () => void }) {
  const repository = new LocalRepository()
  const [tab, setTab] = useState<'summary' | 'partners' | 'expenses' | 'settlements' | 'reports' | 'close' | 'backup'>('summary')
  const [fairs, setFairs] = useState<Extract<EntityEnvelope, { type: 'Fair' }>[]>([])
  const [fairId, setFairId] = useState('')
  const [partners, setPartners] = useState<Extract<EntityEnvelope, { type: 'Partner' }>[]>([])
  const [books, setBooks] = useState<Extract<EntityEnvelope, { type: 'Book' }>[]>([])
  const [bills, setBills] = useState<Extract<EntityEnvelope, { type: 'SalesBill' }>[]>([])
  const [expenses, setExpenses] = useState<Extract<EntityEnvelope, { type: 'Expense' }>[]>([])
  const [auditLogs, setAuditLogs] = useState<Extract<EntityEnvelope, { type: 'AuditLog' }>[]>([])
  const [balances, setBalances] = useState<Record<string, number>>({})
  const [summary, setSummary] = useState({ billCount: 0, grossMrpPaise: 0, netSalePaise: 0, partnerEarningsPaise: 0, storeRetainedPaise: 0, discountShortfallPaise: 0, overheadPaise: 0, operatingResultPaise: 0 })
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10))
  const [expenseCategory, setExpenseCategory] = useState('stall')
  const [expenseAmount, setExpenseAmount] = useState('')
  const [expenseMode, setExpenseMode] = useState<'cash' | 'online'>('cash')
  const [expenseCharge, setExpenseCharge] = useState<'overhead' | 'partner'>('overhead')
  const [expensePartner, setExpensePartner] = useState('')
  const [expenseReason, setExpenseReason] = useState('')
  const [expenseNotes, setExpenseNotes] = useState('')
  const [settlementPartner, setSettlementPartner] = useState('')
  const [settlementDirection, setSettlementDirection] = useState<'paid-to-partner' | 'received-from-partner'>('paid-to-partner')
  const [settlementAmount, setSettlementAmount] = useState('')
  const [settlementMode, setSettlementMode] = useState<'cash' | 'online'>('cash')
  const [settlementReference, setSettlementReference] = useState('')
  const [closeDate, setCloseDate] = useState(new Date().toISOString().slice(0, 10))
  const [openingFloat, setOpeningFloat] = useState('')
  const [physicalCash, setPhysicalCash] = useState('')
  const [closingResult, setClosingResult] = useState<Extract<EntityEnvelope, { type: 'DailyClosing' } | null> | null>(null)
  const [backupPreview, setBackupPreview] = useState('')
  const [supplies, setSupplies] = useState<Extract<EntityEnvelope, { type: 'BookSupply' }>[]>([])
  const [stockRemaining, setStockRemaining] = useState<Record<string, number>>({})
  const [nextFairId, setNextFairId] = useState('')
  const [fairCloseReason, setFairCloseReason] = useState('')
  const [closeCounts, setCloseCounts] = useState<Record<string, { returned: number; carried: number; damaged: number; missing: number }>>({})
  const [recordLetter, setRecordLetter] = useState('')
  const [editingExpenseId, setEditingExpenseId] = useState('')
  const [expenseCorrectionReason, setExpenseCorrectionReason] = useState('')

  async function refresh() {
    if (!repository) return
    const all = await repository.getAll()
    const nextFairs = all.filter((item): item is Extract<EntityEnvelope, { type: 'Fair' }> => item.type === 'Fair')
    setFairs(nextFairs)
    setPartners(all.filter((item): item is Extract<EntityEnvelope, { type: 'Partner' }> => item.type === 'Partner'))
    setBooks(all.filter((item): item is Extract<EntityEnvelope, { type: 'Book' }> => item.type === 'Book'))
    setBills(all.filter((item): item is Extract<EntityEnvelope, { type: 'SalesBill' }> => item.type === 'SalesBill'))
    setExpenses(all.filter((item): item is Extract<EntityEnvelope, { type: 'Expense' }> => item.type === 'Expense'))
    setAuditLogs(all.filter((item): item is Extract<EntityEnvelope, { type: 'AuditLog' }> => item.type === 'AuditLog'))
    setSupplies(all.filter((item): item is Extract<EntityEnvelope, { type: 'BookSupply' }> => item.type === 'BookSupply'))
    setStockRemaining(await new ReportingService(repository).stockRemaining(fairId || undefined))
    const financial = new FinancialService(repository)
    setBalances(await financial.partnerBalances(fairId || undefined))
    setSummary(await financial.salesSummary(fairId || undefined))
  }
  useEffect(() => { void refresh() }, [fairId])

  async function saveExpense() {
    setError(''); setMessage('')
    if (!repository || (!editingExpenseId && !fairId)) return setError('Select a fair')
    try {
      const currentExpense = expenses.find((expense) => expense.id === editingExpenseId)
      const input = {
        fairId: currentExpense?.fairId ?? fairId,
        category: expenseCategory, businessDate: expenseDate,
        amountPaise: Math.round(Number(expenseAmount) * 100), paymentMode: expenseMode,
        paidBy: currentExpense?.paidBy ?? 'OnlyCartoons', partnerId: expenseCharge === 'partner' ? expensePartner : null,
        chargeType: expenseCharge, reason: expenseReason, notes: expenseNotes,
      }
      if (editingExpenseId) {
        await new ExpenseService(repository).update(editingExpenseId, input, expenseCorrectionReason)
      } else {
        await new ExpenseService(repository).create(input)
      }
      setEditingExpenseId(''); setExpenseCorrectionReason('')
      setExpenseAmount(''); setExpenseReason(''); setExpenseNotes('')
      setMessage(editingExpenseId ? 'Expense updated.' : 'Expense saved.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Expense could not be saved') }
  }

  function startExpenseEdit(expense: Extract<EntityEnvelope, { type: 'Expense' }>) {
    setEditingExpenseId(expense.id)
    setExpenseDate(expense.businessDate)
    setExpenseCategory(expense.category)
    setExpenseAmount((expense.amountPaise / 100).toFixed(2))
    setExpenseMode(expense.paymentMode)
    setExpenseCharge(expense.chargeType)
    setExpensePartner(expense.partnerId ?? '')
    setExpenseReason(expense.reason)
    setExpenseNotes(expense.notes)
    setExpenseCorrectionReason('')
  }

  function cancelExpenseEdit() {
    setEditingExpenseId('')
    setExpenseCorrectionReason('')
    setExpenseAmount('')
    setExpenseReason('')
    setExpenseNotes('')
  }

  async function saveSettlement() {
    setError(''); setMessage('')
    if (!repository || !fairId || !settlementPartner) return setError('Select a fair and partner')
    try {
      await new SettlementService(repository).settle({
        fairId, partnerId: settlementPartner, direction: settlementDirection,
        amountPaise: Math.round(Number(settlementAmount) * 100), paymentMode: settlementMode,
        reference: settlementReference, businessDate: closeDate,
      })
      setSettlementAmount(''); setSettlementReference(''); setMessage('Settlement recorded.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Settlement could not be saved') }
  }

  async function closeDay() {
    setError(''); setMessage('')
    if (!repository || !fairId) return setError('Select a fair')
    try {
      const result = await new ReconciliationService(repository).closeDay({
        fairId, businessDate: closeDate, openingFloatPaise: Math.round(Number(openingFloat) * 100), reason: '',
      }, Math.round(Number(physicalCash) * 100))
      setClosingResult(result)
      setMessage(result.differencePaise === 0 ? 'Cash reconciles exactly.' : 'Cash has a difference to review.')
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Daily close could not be saved') }
  }

  async function closeFair() {
    setError(''); setMessage('')
    if (!repository || !fairId) return setError('Select the fair to close')
    if (!fairCloseReason.trim()) return setError('A reason is required')
    try {
      const classifications = supplies.map((supply) => ({
        bookSupplyId: supply.id,
        ...(closeCounts[supply.id] ?? { returned: 0, carried: stockRemaining[supply.id] ?? 0, damaged: 0, missing: 0 }),
      }))
      await new FairCloseService(repository).closeFair(fairId, nextFairId || null, closeDate, fairCloseReason, classifications)
      setMessage('Fair closing posted. Carry-forward movements were recorded.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Fair close could not be saved') }
  }

  async function exportBackup() {
    setError(''); setMessage('')
    if (!window.confirm('Create a plain, unencrypted full backup containing sensitive business records?')) return
    try {
      const blob = await new BackupService().createLocalPackage()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `onlycartoons-${new Date().toISOString().slice(0, 10)}.ocbackup`
      link.click()
      URL.revokeObjectURL(url)
      setMessage('Plain local backup created.')
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Backup could not be created') }
  }

  async function restoreBackup(file: File) {
    setError(''); setMessage('')
    try {
      const service = new BackupService()
      const preview = await service.previewAndValidate(file)
      setBackupPreview(`Backup export date: ${preview.createdAt} · Fairs ${preview.fairCount} · Partners ${preview.partnerCount} · Bills ${preview.billCount}`)
      if (!window.confirm('A restore replaces all current local data. Create a safety backup and continue only if you have confirmed this file?')) return
      await exportBackup()
      if (!window.confirm('Replace the current local database with this plain backup?')) return
      await service.restore(file)
      setMessage('Local backup restored.')
      window.location.reload()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Backup validation failed') }
  }

  function exportPlainReport() {
    if (!window.confirm('Export a plain-text sensitive financial report? It will contain money and partner records.')) return
    const csv = ['Bill,Date,Gross MRP,Net Sale,Status', ...bills.filter((bill) => !fairId || bill.fairId === fairId).map((bill) =>
      [bill.billNumber, bill.businessDate, bill.grossMrpPaise, bill.netSalePaise, bill.status].join(',')
    )].join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const link = document.createElement('a'); link.href = url; link.download = 'sales-report.csv'; link.click(); URL.revokeObjectURL(url)
  }

  const money = (paise: number) => `₹${(paise / 100).toFixed(2)}`
  const bookTitleForSupply = (supply: Extract<EntityEnvelope, { type: 'BookSupply' }>) =>
    books.find((book) => book.id === supply.bookId)?.title
  const unlinkedSupplies = supplies.filter((supply) => !bookTitleForSupply(supply))

  return <>
    <header className="page-header"><div><p className="eyebrow">Financial area</p><h1>Finance</h1></div></header>
    <label className="fair-select">Active fair<select value={fairId} onChange={(event) => setFairId(event.target.value)}><option value="">All fairs</option>{sortByName(fairs, (fair) => fair.name).map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></label>
    <div className="segmented finance-tabs">
      {([['summary','Money'],['partners','Partner balances'],['expenses','Expenses'],['settlements','Settlements'],['reports','Reports'],['close','Fair close'],['backup','Backup']] as const).map(([key, label]) => <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}</button>)}
    </div>
    {message && <p className="success">{message}</p>}
    {error && <p className="error">{error}</p>}
    {tab === 'summary' && <section className="action-grid finance-grid">
      <button><strong>{money(summary.storeRetainedPaise)}</strong><span>Store retained revenue</span></button>
      <button><strong>{money(summary.partnerEarningsPaise)}</strong><span>Partner earnings</span></button>
      <button><strong>{money(summary.overheadPaise)}</strong><span>Business expenses</span></button>
      <button><strong>{money(summary.operatingResultPaise)}</strong><span>Operating result</span></button>
    </section>}
    {tab === 'partners' && <section className="list-panel"><h2>Partner balances</h2><AlphabetFilter label="Partner first letter" value={recordLetter} onChange={setRecordLetter} />{sortByName(partners, (partner) => partner.name).filter((partner) => matchesAlphabetFilter(partner.name, recordLetter)).map((partner) => {
      const balance = balances[partner.id] ?? 0
      return <div className="list-row" key={partner.id}><strong>{partner.name}</strong><span>{balance >= 0 ? `We owe ${money(balance)}` : `${partner.name} owes ${money(-balance)}`}</span></div>
    })}{partners.length === 0 && <p>No partners.</p>}{partners.length > 0 && !partners.some((partner) => matchesAlphabetFilter(partner.name, recordLetter)) && <p>No partners match this letter.</p>}</section>}
    {tab === 'expenses' && <>
      <section className="panel form-grid"><h2>{editingExpenseId ? 'Edit expense' : 'Add expense'}</h2>
        <label>Date<input type="date" value={expenseDate} onChange={(event) => setExpenseDate(event.target.value)} /></label>
        <label>Category<select value={expenseCategory} onChange={(event) => setExpenseCategory(event.target.value)}><option value="electricity">Electricity</option><option value="food">Food</option><option value="miscellaneous">Miscellaneous</option><option value="packaging">Packaging</option><option value="printing">Printing</option><option value="stall">Stall rent</option><option value="transport">Transport</option></select></label>
        <label>Amount in rupees<input type="number" min="0" step="0.01" value={expenseAmount} onChange={(event) => setExpenseAmount(event.target.value)} /></label>
        <label>Payment method<select value={expenseMode} onChange={(event) => setExpenseMode(event.target.value as 'cash' | 'online')}><option value="cash">Cash</option><option value="online">Online</option></select></label>
        <label>Charge type<select value={expenseCharge} onChange={(event) => setExpenseCharge(event.target.value as 'overhead' | 'partner')}><option value="overhead">Stall overhead</option><option value="partner">Partner-specific</option></select></label>
        {expenseCharge === 'partner' && <label>Partner<select value={expensePartner} onChange={(event) => setExpensePartner(event.target.value)}><option value="">Select partner</option>{sortByName(partners, (partner) => partner.name).map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></label>}
        {expenseCharge === 'partner' && <label>Reason required<input value={expenseReason} onChange={(event) => setExpenseReason(event.target.value)} /></label>}
        <label>Notes<input value={expenseNotes} onChange={(event) => setExpenseNotes(event.target.value)} /></label>
        {editingExpenseId && <label>Reason for correction<input value={expenseCorrectionReason} onChange={(event) => setExpenseCorrectionReason(event.target.value)} /></label>}
        <button className="primary" disabled={Boolean(editingExpenseId) && !expenseCorrectionReason.trim()} onClick={saveExpense}>{editingExpenseId ? 'Save changes' : 'Save expense'}</button>
        {editingExpenseId && <button className="secondary" onClick={cancelExpenseEdit}>Cancel edit</button>}
      </section>
      <section className="list-panel"><h2>Expense ledger</h2><AlphabetFilter label="Category first letter" value={recordLetter} onChange={setRecordLetter} />{sortByName(expenses.filter((expense) => !fairId || expense.fairId === fairId), (expense) => expense.category).filter((expense) => matchesAlphabetFilter(expense.category, recordLetter)).map((expense) => {
        const edits = auditLogs.filter((audit) => audit.entityType === 'Expense' && audit.entityId === expense.id && audit.operation === 'expense-edited')
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
        return <div className="list-row" key={expense.id}><span><strong>{expense.category}</strong><small>{expense.businessDate} · {money(expense.amountPaise)} · {fairs.find((fair) => fair.id === expense.fairId)?.name ?? 'Unknown fair'}</small>{edits.map((audit) => <small key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</small>)}</span><button className="secondary" onClick={() => startExpenseEdit(expense)}>Edit</button></div>
      })}{expenses.filter((expense) => !fairId || expense.fairId === fairId).length === 0 && <p>No expenses.</p>}{expenses.some((expense) => !fairId || expense.fairId === fairId) && !expenses.some((expense) => (!fairId || expense.fairId === fairId) && matchesAlphabetFilter(expense.category, recordLetter)) && <p>No expenses match this letter.</p>}</section>
    </>}
    {tab === 'settlements' && <>
      <section className="panel form-grid"><h2>Record settlement</h2>
        <label>Partner<select value={settlementPartner} onChange={(event) => setSettlementPartner(event.target.value)}><option value="">Select partner</option>{sortByName(partners, (partner) => partner.name).map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></label>
        <label>Direction<select value={settlementDirection} onChange={(event) => setSettlementDirection(event.target.value as typeof settlementDirection)}><option value="paid-to-partner">Paid to partner</option><option value="received-from-partner">Received from partner</option></select></label>
        <label>Amount in rupees<input type="number" min="0" step="0.01" value={settlementAmount} onChange={(event) => setSettlementAmount(event.target.value)} /></label>
        <label>Payment method<select value={settlementMode} onChange={(event) => setSettlementMode(event.target.value as 'cash' | 'online')}><option value="cash">Cash</option><option value="online">Online</option></select></label>
        <label>Reference<input value={settlementReference} onChange={(event) => setSettlementReference(event.target.value)} /></label>
        <button className="primary" onClick={saveSettlement}>Record settlement</button>
      </section>
      <section className="panel form-grid"><h2>Daily cash check</h2><label>Date<input type="date" value={closeDate} onChange={(event) => setCloseDate(event.target.value)} /></label><label>Opening float (₹)<input type="number" value={openingFloat} onChange={(event) => setOpeningFloat(event.target.value)} /></label><label>Physical closing cash (₹)<input type="number" value={physicalCash} onChange={(event) => setPhysicalCash(event.target.value)} /></label><button className="primary" onClick={closeDay}>Calculate and close day</button>{closingResult && <p className={closingResult.differencePaise === 0 ? 'success' : 'error'}>Expected {money(closingResult.expectedClosingCashPaise)} · Difference {money(closingResult.differencePaise)}</p>}</section>
    </>}
    {tab === 'reports' && <section className="action-grid"><button onClick={exportPlainReport}><strong>Sales report</strong><span>Export plain CSV after confirmation</span></button><button><strong>Stock remaining</strong><span>Inventory summary in Finance</span></button><button><strong>Fair closing</strong><span>Use fair-close workflow</span></button></section>}
    {tab === 'close' && <section className="panel form-grid"><h2>Fair closing</h2>
      <label>Closing date<input type="date" value={closeDate} onChange={(event) => setCloseDate(event.target.value)} /></label>
      <label>Carry forward to<select value={nextFairId} onChange={(event) => setNextFairId(event.target.value)}><option value="">No next fair yet</option>{sortByName(fairs.filter((fair) => fair.id !== fairId), (fair) => fair.name).map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></label>
      <label>Closing reason<input value={fairCloseReason} onChange={(event) => setFairCloseReason(event.target.value)} /></label>
      <div className="full-row list-panel"><h3>Physical inventory classification</h3>
        {unlinkedSupplies.length > 0 && <p className="error">{unlinkedSupplies.length} supply record(s) have no matching book record. They are labeled Unlinked book supply below.</p>}
        <AlphabetFilter label="Book first letter" value={recordLetter} onChange={setRecordLetter} />
        {sortByName(supplies, (supply) => bookTitleForSupply(supply) ?? 'Unlinked book supply').filter((supply) => matchesAlphabetFilter(bookTitleForSupply(supply) ?? 'Unlinked book supply', recordLetter)).map((supply) => {
        const count = closeCounts[supply.id] ?? { returned: 0, carried: stockRemaining[supply.id] ?? 0, damaged: 0, missing: 0 }
        const update = (field: 'returned' | 'carried' | 'damaged' | 'missing', value: number) => setCloseCounts((current) => ({ ...current, [supply.id]: { ...(current[supply.id] ?? count), [field]: Math.max(0, value) } }))
        const bookTitle = bookTitleForSupply(supply)
        return <div className="close-row" key={supply.id}><div><strong>{bookTitle ?? 'Unlinked book supply'} · calculated {stockRemaining[supply.id] ?? 0}</strong>{!bookTitle && <small>Book record unavailable · supply ID {supply.id}</small>}</div>
          <label>Returned<input type="number" min="0" value={count.returned} onChange={(event) => update('returned', Number(event.target.value) || 0)} /></label>
          <label>Carry forward<input type="number" min="0" value={count.carried} onChange={(event) => update('carried', Number(event.target.value) || 0)} /></label>
          <label>Damaged<input type="number" min="0" value={count.damaged} onChange={(event) => update('damaged', Number(event.target.value) || 0)} /></label>
          <label>Missing<input type="number" min="0" value={count.missing} onChange={(event) => update('missing', Number(event.target.value) || 0)} /></label>
        </div>
      })}{supplies.length === 0 && <p>No book supplies.</p>}{supplies.length > 0 && !supplies.some((supply) => matchesAlphabetFilter(bookTitleForSupply(supply) ?? 'Unlinked book supply', recordLetter)) && <p>No supplies match this letter.</p>}</div>
      <button className="primary" onClick={closeFair}>Post fair close</button>
    </section>}
    {tab === 'backup' && <section className="panel form-grid"><h2>Plain local backup</h2><p className="full-row">This backup is not encrypted and contains sensitive business data. Store it securely outside this iPad.</p>{backupPreview && <p className="full-row">{backupPreview}</p>}<button className="primary" onClick={exportBackup}>Create plain backup</button><label className="full-row">Restore backup<input type="file" accept=".ocbackup,application/json" onChange={(event) => { const file = event.target.files?.[0]; if (file) void restoreBackup(file) }} /></label></section>}
  </>
}
