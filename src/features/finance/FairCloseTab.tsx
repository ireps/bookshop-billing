import { useMemo, useState } from 'react'
import AlphabetFilter from '../../components/AlphabetFilter'
import DeleteButton from '../../components/DeleteButton'
import { matchesAlphabetFilter, sortByName } from '../../domain/alphabetFilter'
import { todayLocal } from '../../domain/dates'
import { repository } from '../../db/localRepository'
import { FairCloseService } from '../../services/finance'
import type { FinanceData } from './useFinanceData'
import { auditsFor, type Rec, type TabProps } from './shared'

type Counts = { returned: number; carried: number; damaged: number; missing: number }
type CountField = keyof Counts

interface Props extends TabProps {
  data: Pick<FinanceData, 'fairs' | 'fairClosings' | 'supplies' | 'inventoryMovements' | 'stockRemaining' | 'auditLogs' | 'fairNames' | 'bookTitles'>
  /** Editing a fair closing switches the Active fair to that closing's fair. */
  setFairId: (fairId: string) => void
}

const UNLINKED = 'Unlinked book supply'

export default function FairCloseTab({ data, fairId, setFairId, refresh, setMessage, setError }: Props) {
  const { fairs, fairClosings, supplies, inventoryMovements, stockRemaining, auditLogs, fairNames, bookTitles } = data
  const [fairCloseDate, setFairCloseDate] = useState(todayLocal)
  const [nextFairId, setNextFairId] = useState('')
  const [reason, setReason] = useState('')
  const [editingId, setEditingId] = useState('')
  const [correctionReason, setCorrectionReason] = useState('')
  const [closeCounts, setCloseCounts] = useState<Record<string, Counts>>({})
  const [letter, setLetter] = useState('')
  const [recordLetter, setRecordLetter] = useState('')

  const titleFor = (supply: Rec<'BookSupply'>) => bookTitles.get(supply.bookId)
  const unlinkedCount = useMemo(() => supplies.filter((supply) => !bookTitles.has(supply.bookId)).length, [supplies, bookTitles])

  async function closeFair() {
    setError(''); setMessage('')
    if (!fairId) return setError('Select the fair to close')
    if (!reason.trim()) return setError('A reason is required')
    try {
      const classifications = supplies.map((supply) => ({
        bookSupplyId: supply.id,
        ...(closeCounts[supply.id] ?? { returned: 0, carried: stockRemaining[supply.id] ?? 0, damaged: 0, missing: 0 }),
      }))
      const service = new FairCloseService(repository)
      if (editingId) await service.editFairClose(editingId, nextFairId || null, fairCloseDate, reason, classifications, correctionReason)
      else await service.closeFair(fairId, nextFairId || null, fairCloseDate, reason, classifications)
      setEditingId(''); setCorrectionReason('')
      setMessage(editingId ? 'Fair closing updated.' : 'Fair closed. Its stock was classified and it can no longer take sales.')
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Fair close could not be saved') }
  }

  function startEdit(close: Rec<'FairClosing'>) {
    setEditingId(close.id)
    setFairId(close.fairId)
    setNextFairId(close.nextFairId ?? '')
    setFairCloseDate(close.businessDate)
    setReason(close.reason)
    setCorrectionReason('')
    const closeMovements = inventoryMovements.filter((movement) => movement.sourceType === 'FairClose'
      && (movement.sourceId === close.id || movement.sourceId === close.fairId))
    const total = (supplyId: string, type: string) => -closeMovements
      .filter((movement) => movement.bookSupplyId === supplyId && movement.movementType === type && movement.fairId === close.fairId)
      .reduce((sum, movement) => sum + movement.quantityDelta, 0)
    setCloseCounts(Object.fromEntries(supplies.map((supply) => [supply.id, {
      returned: total(supply.id, 'return'), carried: total(supply.id, 'carry-forward'),
      damaged: total(supply.id, 'damage'), missing: total(supply.id, 'adjustment'),
    }])))
  }

  const alreadyClosed = !editingId && fairClosings.some((closing) => closing.fairId === fairId && closing.status === 'closed')
  const titleOrUnlinked = (supply: Rec<'BookSupply'>) => titleFor(supply) ?? UNLINKED
  const shownClosings = fairClosings.filter((close) => !fairId || close.fairId === fairId)
  const fairName = (close: Rec<'FairClosing'>) => fairNames.get(close.fairId) ?? ''
  return <>
    <section className="panel form-grid"><h2>{editingId ? 'Edit fair closing' : 'Fair closing'}</h2>
      <label>Closing date<input type="date" value={fairCloseDate} onChange={(event) => setFairCloseDate(event.target.value)} /></label>
      <label>Carry forward to<select value={nextFairId} onChange={(event) => setNextFairId(event.target.value)}><option value="">No next fair yet</option>{sortByName(fairs.filter((fair) => fair.id !== fairId), (fair) => fair.name).map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></label>
      <label>Closing reason<input required value={reason} onChange={(event) => setReason(event.target.value)} /></label>
      {editingId && <label>Reason for correction<input value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} /></label>}
      <div className="full-row list-panel"><h3>Physical inventory classification</h3>
        {unlinkedCount > 0 && <p className="error">{unlinkedCount} supply record(s) have no matching book record. They are labeled Unlinked book supply below.</p>}
        <AlphabetFilter label="Book first letter" value={letter} onChange={setLetter} />
        {sortByName(supplies, titleOrUnlinked).filter((supply) => matchesAlphabetFilter(titleOrUnlinked(supply), letter)).map((supply) => {
          const count = closeCounts[supply.id] ?? { returned: 0, carried: stockRemaining[supply.id] ?? 0, damaged: 0, missing: 0 }
          const update = (field: CountField, value: number) => setCloseCounts((current) => ({ ...current, [supply.id]: { ...(current[supply.id] ?? count), [field]: Math.max(0, value) } }))
          const bookTitle = titleFor(supply)
          return <div className="close-row" key={supply.id}><div><strong>{bookTitle ?? UNLINKED} · calculated {stockRemaining[supply.id] ?? 0}</strong>{!bookTitle && <small>Book record unavailable · supply ID {supply.id}</small>}</div>
            <label>Returned<input type="number" min="0" value={count.returned} onChange={(event) => update('returned', Number(event.target.value) || 0)} /></label>
            <label>Carry forward<input type="number" min="0" value={count.carried} onChange={(event) => update('carried', Number(event.target.value) || 0)} /></label>
            <label>Damaged<input type="number" min="0" value={count.damaged} onChange={(event) => update('damaged', Number(event.target.value) || 0)} /></label>
            <label>Missing<input type="number" min="0" value={count.missing} onChange={(event) => update('missing', Number(event.target.value) || 0)} /></label>
          </div>
        })}
        {supplies.length === 0 && <p>No book supplies.</p>}
        {supplies.length > 0 && !supplies.some((supply) => matchesAlphabetFilter(titleOrUnlinked(supply), letter)) && <p>No supplies match this letter.</p>}
      </div>
      <button className="primary" disabled={alreadyClosed || (Boolean(editingId) && !correctionReason.trim())} onClick={() => void closeFair()}>{editingId ? 'Save fair close' : 'Post fair close'}</button>
      {editingId && <button className="secondary" onClick={() => { setEditingId(''); setCorrectionReason('') }}>Cancel edit</button>}
    </section>
    <section className="list-panel"><h2>Fair closing records</h2><AlphabetFilter label="Fair first letter" value={recordLetter} onChange={setRecordLetter} />
      {sortByName(shownClosings, fairName).filter((close) => matchesAlphabetFilter(fairName(close), recordLetter)).map((close) => {
        const edits = auditsFor(auditLogs, 'FairClosing', close.id, ['fair-closing-edited', 'fair-closing-posted'])
        return <div className="list-row" key={close.id}><span><strong>{fairNames.get(close.fairId) ?? 'Unknown fair'}</strong><small>{close.businessDate} · {close.nextFairId ? `Carry forward to ${fairNames.get(close.nextFairId) ?? 'unknown fair'}` : 'No carry-forward fair'} · {close.reason}</small>{edits.map((audit) => <small key={audit.id}>{audit.operation === 'fair-closing-posted' ? 'Posted' : `Edited ${audit.createdAt.slice(0, 10)}`} · {audit.reason}</small>)}</span><button className="secondary" onClick={() => startEdit(close)}>Edit</button><DeleteButton type="FairClosing" id={close.id} name={`fair close of ${fairNames.get(close.fairId) ?? 'fair'}`} onError={setError} onDone={(done) => { if (editingId === close.id) { setEditingId(''); setCorrectionReason('') }; setMessage(done); void refresh() }} /></div>
      })}
      {!shownClosings.some((close) => matchesAlphabetFilter(fairName(close), recordLetter)) && <p>No fair closings match this filter.</p>}
    </section>
  </>
}
