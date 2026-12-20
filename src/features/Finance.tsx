import { useCallback, useEffect, useState } from 'react'
import { LocalRepository } from '../db/localRepository'
import { FinancialService, ExpenseService, SettlementService, ReconciliationService, FairCloseService, ReportingService } from '../services/finance'
import { BackupService, deliverBackup, takeSelectedFile } from '../services/backup'
import { todayLocal } from '../domain/dates'
import { useAppStore } from '../stores/appStore'
import type { EntityEnvelope } from '../types/domain'
import AlphabetFilter from '../components/AlphabetFilter'
import Toast from '../components/Toast'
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
  const [settlements, setSettlements] = useState<Extract<EntityEnvelope, { type: 'PartnerSettlement' }>[]>([])
  const [dailyClosings, setDailyClosings] = useState<Extract<EntityEnvelope, { type: 'DailyClosing' }>[]>([])
  const [fairClosings, setFairClosings] = useState<Extract<EntityEnvelope, { type: 'FairClosing' }>[]>([])
  const [inventoryMovements, setInventoryMovements] = useState<Extract<EntityEnvelope, { type: 'InventoryMovement' }>[]>([])
  const [auditLogs, setAuditLogs] = useState<Extract<EntityEnvelope, { type: 'AuditLog' }>[]>([])
  const [balances, setBalances] = useState<Record<string, number>>({})
  const [summary, setSummary] = useState({ billCount: 0, grossMrpPaise: 0, netSalePaise: 0, partnerEarningsPaise: 0, storeRetainedPaise: 0, discountShortfallPaise: 0, overheadPaise: 0, operatingResultPaise: 0 })
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const dismissMessage = useCallback(() => setMessage(''), [])
  const dismissError = useCallback(() => setError(''), [])

  const recordBackup = useAppStore((state) => state.recordBackup)
  const lastBackupAt = useAppStore((state) => state.lastBackupAt)
  const [expenseDate, setExpenseDate] = useState(todayLocal)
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
  const [editingSettlementId, setEditingSettlementId] = useState('')
  const [settlementCorrectionReason, setSettlementCorrectionReason] = useState('')
  const [settlementDate, setSettlementDate] = useState(todayLocal)
  const [cashCheckDate, setCashCheckDate] = useState(todayLocal)
  const [fairCloseDate, setFairCloseDate] = useState(todayLocal)
  const [openingFloat, setOpeningFloat] = useState('')
  const [physicalCash, setPhysicalCash] = useState('')
  const [editingDailyClosingId, setEditingDailyClosingId] = useState('')
  const [dailyClosingCorrectionReason, setDailyClosingCorrectionReason] = useState('')
  const [closingResult, setClosingResult] = useState<Extract<EntityEnvelope, { type: 'DailyClosing' } | null> | null>(null)
  const [backupPreview, setBackupPreview] = useState('')
  const [supplies, setSupplies] = useState<Extract<EntityEnvelope, { type: 'BookSupply' }>[]>([])
  const [stockRemaining, setStockRemaining] = useState<Record<string, number>>({})
  const [nextFairId, setNextFairId] = useState('')
  const [fairCloseReason, setFairCloseReason] = useState('')
  const [editingFairCloseId, setEditingFairCloseId] = useState('')
  const [fairCloseCorrectionReason, setFairCloseCorrectionReason] = useState('')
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
    setSettlements(all.filter((item): item is Extract<EntityEnvelope, { type: 'PartnerSettlement' }> => item.type === 'PartnerSettlement'))
    setDailyClosings(all.filter((item): item is Extract<EntityEnvelope, { type: 'DailyClosing' }> => item.type === 'DailyClosing'))
    setFairClosings(all.filter((item): item is Extract<EntityEnvelope, { type: 'FairClosing' }> => item.type === 'FairClosing'))
    setInventoryMovements(all.filter((item): item is Extract<EntityEnvelope, { type: 'InventoryMovement' }> => item.type === 'InventoryMovement'))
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
    if (!repository || (!editingSettlementId && !fairId) || !settlementPartner) return setError('Select a fair and partner')
    try {
      const current = settlements.find((settlement) => settlement.id === editingSettlementId)
      const input = {
        fairId: current?.fairId ?? fairId,
        partnerId: settlementPartner, direction: settlementDirection,
        amountPaise: Math.round(Number(settlementAmount) * 100), paymentMode: settlementMode,
        reference: settlementReference, businessDate: settlementDate,
      }
      if (editingSettlementId) {
        await new SettlementService(repository).update(editingSettlementId, input, settlementCorrectionReason)
      } else {
        await new SettlementService(repository).settle(input)
      }
      setEditingSettlementId(''); setSettlementCorrectionReason('')
      setSettlementAmount(''); setSettlementReference('')
      setMessage(editingSettlementId ? 'Settlement updated.' : 'Settlement recorded.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Settlement could not be saved') }
  }

  function startSettlementEdit(settlement: Extract<EntityEnvelope, { type: 'PartnerSettlement' }>) {
    setEditingSettlementId(settlement.id)
    setSettlementPartner(settlement.partnerId)
    setSettlementDirection(settlement.direction)
    setSettlementAmount((settlement.amountPaise / 100).toFixed(2))
    setSettlementMode(settlement.paymentMode)
    setSettlementReference(settlement.reference)
    setSettlementDate(settlement.businessDate)
    setSettlementCorrectionReason('')
  }

  async function closeDay() {
    setError(''); setMessage('')
    if (!repository || (!editingDailyClosingId && !fairId)) return setError('Select a fair')
    try {
      const current = dailyClosings.find((closing) => closing.id === editingDailyClosingId)
      const input = {
        fairId: current?.fairId ?? fairId,
        businessDate: cashCheckDate, openingFloatPaise: Math.round(Number(openingFloat) * 100),
      }
      const reconciliation = new ReconciliationService(repository)
      const result = editingDailyClosingId
        ? await reconciliation.updateClosing(editingDailyClosingId, input, Math.round(Number(physicalCash) * 100), dailyClosingCorrectionReason)
        : await reconciliation.closeDay({ ...input, reason: '' }, Math.round(Number(physicalCash) * 100))
      setClosingResult(result)
      setEditingDailyClosingId(''); setDailyClosingCorrectionReason('')
      setMessage(result.differencePaise === 0 ? 'Cash reconciles exactly.' : 'Cash has a difference to review.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Daily close could not be saved') }
  }

  function startDailyClosingEdit(closing: Extract<EntityEnvelope, { type: 'DailyClosing' }>) {
    setEditingDailyClosingId(closing.id)
    setFairId(closing.fairId)
    setCashCheckDate(closing.businessDate)
    setOpeningFloat((closing.openingFloatPaise / 100).toFixed(2))
    setPhysicalCash((closing.physicalClosingCashPaise / 100).toFixed(2))
    setClosingResult(closing)
    setDailyClosingCorrectionReason('')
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
      if (editingFairCloseId) {
        await new FairCloseService(repository).editFairClose(
          editingFairCloseId, nextFairId || null, fairCloseDate, fairCloseReason, classifications, fairCloseCorrectionReason,
        )
      } else {
        await new FairCloseService(repository).closeFair(fairId, nextFairId || null, fairCloseDate, fairCloseReason, classifications)
      }
      setEditingFairCloseId(''); setFairCloseCorrectionReason('')
      setMessage(editingFairCloseId ? 'Fair closing updated.' : 'Fair closed. Its stock was classified and it can no longer take sales.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Fair close could not be saved') }
  }

  function startFairCloseEdit(close: Extract<EntityEnvelope, { type: 'FairClosing' }>) {
    setEditingFairCloseId(close.id)
    setFairId(close.fairId)
    setNextFairId(close.nextFairId ?? '')
    setFairCloseDate(close.businessDate)
    setFairCloseReason(close.reason)
    setFairCloseCorrectionReason('')
    const closeMovements = inventoryMovements.filter((movement) => movement.sourceType === 'FairClose'
      && (movement.sourceId === close.id || movement.sourceId === close.fairId))
    const classifications = Object.fromEntries(supplies.map((supply) => {
      const movements = closeMovements.filter((movement) => movement.bookSupplyId === supply.id)
      return [supply.id, {
        returned: -movements.filter((movement) => movement.movementType === 'return' && movement.fairId === close.fairId).reduce((sum, movement) => sum + movement.quantityDelta, 0),
        carried: -movements.filter((movement) => movement.movementType === 'carry-forward' && movement.fairId === close.fairId).reduce((sum, movement) => sum + movement.quantityDelta, 0),
        damaged: -movements.filter((movement) => movement.movementType === 'damage' && movement.fairId === close.fairId).reduce((sum, movement) => sum + movement.quantityDelta, 0),
        missing: -movements.filter((movement) => movement.movementType === 'adjustment' && movement.fairId === close.fairId).reduce((sum, movement) => sum + movement.quantityDelta, 0),
      }]
    }))
    setCloseCounts(classifications)
  }

  /** Creates a backup and hands it to the user. Returns how it was delivered; records the date unless cancelled. */
  async function saveBackup() {
    const blob = await new BackupService().createLocalPackage()
    const result = await deliverBackup(blob, `onlycartoons-${todayLocal()}.ocbackup`)
    if (result !== 'cancelled') recordBackup(new Date().toISOString())
    return result
  }

  async function exportBackup() {
    setError(''); setMessage('')
    if (!window.confirm('Create a plain, unencrypted full backup containing sensitive business records?')) return
    try {
      setMessage(await saveBackup() === 'cancelled'
        ? 'Backup cancelled. Nothing was saved.'
        : 'Backup created. Keep it in Files or iCloud, and a second place.')
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Backup could not be created') }
  }

  async function restoreBackup(file: File) {
    setError(''); setMessage('')
    try {
      const service = new BackupService()
      const preview = await service.previewAndValidate(file)
      setBackupPreview(`Backup export date: ${preview.createdAt} · Fairs ${preview.fairCount} · Partners ${preview.partnerCount} · Bills ${preview.billCount}`)
      if (!window.confirm('A restore replaces all current local data. First save a safety backup of the current data, then restore this file?')) return
      await service.restore(file, {
        safetyBackup: async () => {
          const result = await saveBackup()
          if (result === 'cancelled') return false
          // A download can be blocked without any error, so ask the user to check it arrived.
          const question = result === 'downloaded'
            ? 'Check that the safety backup file was downloaded (Files → Downloads). Only if it is there, press OK to replace the current data with the chosen backup.'
            : 'Safety backup saved. Replace the current local database with the chosen backup?'
          return window.confirm(question)
        },
      })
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
    const link = document.createElement('a'); link.href = url; link.download = 'sales-report.csv'; link.click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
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
    <Toast message={message} error={error} onDismissMessage={dismissMessage} onDismissError={dismissError} />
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
        <label>Amount in rupees<input required type="number" min="0.01" step="0.01" value={expenseAmount} onChange={(event) => setExpenseAmount(event.target.value)} /></label>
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
      <section className="panel form-grid"><h2>{editingSettlementId ? 'Edit settlement' : 'Record settlement'}</h2>
        <label>Partner<select value={settlementPartner} onChange={(event) => setSettlementPartner(event.target.value)}><option value="">Select partner</option>{sortByName(partners, (partner) => partner.name).map((partner) => <option value={partner.id} key={partner.id}>{partner.name}</option>)}</select></label>
        <label>Direction<select value={settlementDirection} onChange={(event) => setSettlementDirection(event.target.value as typeof settlementDirection)}><option value="paid-to-partner">Paid to partner</option><option value="received-from-partner">Received from partner</option></select></label>
        <label>Amount in rupees<input required type="number" min="0.01" step="0.01" value={settlementAmount} onChange={(event) => setSettlementAmount(event.target.value)} /></label>
        <label>Payment method<select value={settlementMode} onChange={(event) => setSettlementMode(event.target.value as 'cash' | 'online')}><option value="cash">Cash</option><option value="online">Online</option></select></label>
        <label>Reference<input value={settlementReference} onChange={(event) => setSettlementReference(event.target.value)} /></label>
        <label>Settlement date<input type="date" value={settlementDate} onChange={(event) => setSettlementDate(event.target.value)} /></label>
        {editingSettlementId && <label>Reason for correction<input value={settlementCorrectionReason} onChange={(event) => setSettlementCorrectionReason(event.target.value)} /></label>}
        <button className="primary" disabled={Boolean(editingSettlementId) && !settlementCorrectionReason.trim()} onClick={saveSettlement}>{editingSettlementId ? 'Save changes' : 'Record settlement'}</button>
        {editingSettlementId && <button className="secondary" onClick={() => { setEditingSettlementId(''); setSettlementCorrectionReason(''); setSettlementAmount(''); setSettlementReference('') }}>Cancel edit</button>}
      </section>
      <section className="list-panel"><h2>Settlement ledger</h2><AlphabetFilter label="Partner first letter" value={recordLetter} onChange={setRecordLetter} />
        {sortByName(settlements.filter((settlement) => !fairId || settlement.fairId === fairId), (settlement) => partners.find((partner) => partner.id === settlement.partnerId)?.name ?? '').filter((settlement) => matchesAlphabetFilter(partners.find((partner) => partner.id === settlement.partnerId)?.name ?? '', recordLetter)).map((settlement) => {
          const edits = auditLogs.filter((audit) => audit.entityType === 'PartnerSettlement' && audit.entityId === settlement.id && audit.operation === 'settlement-edited')
            .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
          return <div className="list-row" key={settlement.id}><span><strong>{partners.find((partner) => partner.id === settlement.partnerId)?.name ?? 'Unknown partner'}</strong><small>{settlement.businessDate} · {settlement.direction} · {money(settlement.amountPaise)} · {settlement.paymentMode}</small>{edits.map((audit) => <small key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</small>)}</span><button className="secondary" onClick={() => startSettlementEdit(settlement)}>Edit</button></div>
        })}
        {!settlements.some((settlement) => (!fairId || settlement.fairId === fairId) && matchesAlphabetFilter(partners.find((partner) => partner.id === settlement.partnerId)?.name ?? '', recordLetter)) && <p>No settlements match this filter.</p>}
      </section>
      <section className="panel form-grid"><h2>{editingDailyClosingId ? 'Edit daily cash check' : 'Daily cash check'}</h2><label>Cash check date<input type="date" value={cashCheckDate} onChange={(event) => setCashCheckDate(event.target.value)} /></label><label>Opening float (₹)<input type="number" min="0" step="0.01" value={openingFloat} onChange={(event) => setOpeningFloat(event.target.value)} /></label><label>Physical closing cash (₹)<input type="number" min="0" step="0.01" value={physicalCash} onChange={(event) => setPhysicalCash(event.target.value)} /></label>
        {editingDailyClosingId && <label>Reason for correction<input value={dailyClosingCorrectionReason} onChange={(event) => setDailyClosingCorrectionReason(event.target.value)} /></label>}
        <button className="primary" disabled={Boolean(editingDailyClosingId) && !dailyClosingCorrectionReason.trim()} onClick={closeDay}>{editingDailyClosingId ? 'Save changes' : 'Calculate and close day'}</button>
        {editingDailyClosingId && <button className="secondary" onClick={() => { setEditingDailyClosingId(''); setDailyClosingCorrectionReason('') }}>Cancel edit</button>}
        {closingResult && <p className={closingResult.differencePaise === 0 ? 'success' : 'error'}>Expected {money(closingResult.expectedClosingCashPaise)} · Difference {money(closingResult.differencePaise)}</p>}
      </section>
      <section className="list-panel"><h2>Daily closing records</h2><AlphabetFilter label="Fair first letter" value={recordLetter} onChange={setRecordLetter} />{sortByName(dailyClosings.filter((closing) => !fairId || closing.fairId === fairId), (closing) => `${fairs.find((fair) => fair.id === closing.fairId)?.name ?? ''} ${closing.businessDate}`).map((closing) => {
        const edits = auditLogs.filter((audit) => audit.entityType === 'DailyClosing' && audit.entityId === closing.id && audit.operation === 'daily-closing-edited')
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
        return <div className="list-row" key={closing.id}><span><strong>{fairs.find((fair) => fair.id === closing.fairId)?.name ?? 'Unknown fair'} · {closing.businessDate}</strong><small>Expected {money(closing.expectedClosingCashPaise)} · Physical {money(closing.physicalClosingCashPaise)} · Difference {money(closing.differencePaise)}</small>{edits.map((audit) => <small key={audit.id}>Edited {audit.createdAt.slice(0, 10)} · {audit.reason}</small>)}</span><button className="secondary" onClick={() => startDailyClosingEdit(closing)}>Edit</button></div>
      })}{!dailyClosings.some((closing) => (!fairId || closing.fairId === fairId) && matchesAlphabetFilter(fairs.find((fair) => fair.id === closing.fairId)?.name ?? '', recordLetter)) && <p>No daily closings match this filter.</p>}</section>
    </>}
    {tab === 'reports' && <section className="action-grid"><button onClick={exportPlainReport}><strong>Sales report</strong><span>Export plain CSV after confirmation</span></button><button><strong>Stock remaining</strong><span>Inventory summary in Finance</span></button><button><strong>Fair closing</strong><span>Use fair-close workflow</span></button></section>}
    {tab === 'close' && <>
      <section className="panel form-grid"><h2>{editingFairCloseId ? 'Edit fair closing' : 'Fair closing'}</h2>
      <label>Closing date<input type="date" value={fairCloseDate} onChange={(event) => setFairCloseDate(event.target.value)} /></label>
      <label>Carry forward to<select value={nextFairId} onChange={(event) => setNextFairId(event.target.value)}><option value="">No next fair yet</option>{sortByName(fairs.filter((fair) => fair.id !== fairId), (fair) => fair.name).map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></label>
      <label>Closing reason<input required value={fairCloseReason} onChange={(event) => setFairCloseReason(event.target.value)} /></label>
      {editingFairCloseId && <label>Reason for correction<input value={fairCloseCorrectionReason} onChange={(event) => setFairCloseCorrectionReason(event.target.value)} /></label>}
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
      <button className="primary" disabled={(!editingFairCloseId && fairClosings.some((closing) => closing.fairId === fairId && closing.status === 'closed')) || (Boolean(editingFairCloseId) && !fairCloseCorrectionReason.trim())} onClick={closeFair}>{editingFairCloseId ? 'Save fair close' : 'Post fair close'}</button>
      {editingFairCloseId && <button className="secondary" onClick={() => { setEditingFairCloseId(''); setFairCloseCorrectionReason('') }}>Cancel edit</button>}
      </section>
      <section className="list-panel"><h2>Fair closing records</h2><AlphabetFilter label="Fair first letter" value={recordLetter} onChange={setRecordLetter} />{sortByName(fairClosings.filter((close) => !fairId || close.fairId === fairId), (close) => fairs.find((fair) => fair.id === close.fairId)?.name ?? '').filter((close) => matchesAlphabetFilter(fairs.find((fair) => fair.id === close.fairId)?.name ?? '', recordLetter)).map((close) => {
        const edits = auditLogs.filter((audit) => audit.entityType === 'FairClosing' && audit.entityId === close.id
          && (audit.operation === 'fair-closing-edited' || audit.operation === 'fair-closing-posted'))
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
        return <div className="list-row" key={close.id}><span><strong>{fairs.find((fair) => fair.id === close.fairId)?.name ?? 'Unknown fair'}</strong><small>{close.businessDate} · {close.nextFairId ? `Carry forward to ${fairs.find((fair) => fair.id === close.nextFairId)?.name ?? 'unknown fair'}` : 'No carry-forward fair'} · {close.reason}</small>{edits.map((audit) => <small key={audit.id}>{audit.operation === 'fair-closing-posted' ? 'Posted' : `Edited ${audit.createdAt.slice(0, 10)}`} · {audit.reason}</small>)}</span><button className="secondary" onClick={() => startFairCloseEdit(close)}>Edit</button></div>
      })}{!fairClosings.some((close) => (!fairId || close.fairId === fairId) && matchesAlphabetFilter(fairs.find((fair) => fair.id === close.fairId)?.name ?? '', recordLetter)) && <p>No fair closings match this filter.</p>}</section>
    </>}
    {tab === 'backup' && <section className="panel form-grid"><h2>Plain local backup</h2><p className="full-row">This backup is not encrypted and contains sensitive business data. Store it securely outside this iPad.</p>{backupPreview && <p className="full-row">{backupPreview}</p>}<p className="full-row">{lastBackupAt ? `Last backup: ${todayLocal(new Date(lastBackupAt))}` : 'No backup has been made on this device yet.'}</p><button className="primary" onClick={exportBackup}>Create plain backup</button><label className="full-row">Restore backup<input type="file" accept=".ocbackup,application/json" onChange={(event) => { const file = takeSelectedFile(event.target); if (file) void restoreBackup(file) }} /></label></section>}
  </>
}
