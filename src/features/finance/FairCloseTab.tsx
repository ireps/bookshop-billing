import { supplyPriceAtDate } from '../../domain/pricing'
import { useMemo, useState } from 'react'
import AlphabetFilter from '../../components/AlphabetFilter'
import DeleteButton from '../../components/DeleteButton'
import Field, { FormGrid } from '../../components/Field'
import RowMenu from '../../components/RowMenu'
import { FilterBar } from '../../components/SearchBox'
import { Alert } from '../../components/ui/alert'
import { Button } from '../../components/ui/button'
import { Card, CardFooter, CardHeader, CardTitle } from '../../components/ui/card'
import { Input } from '../../components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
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
  const visibleSupplies = sortByName(supplies, titleOrUnlinked).filter((supply) => matchesAlphabetFilter(titleOrUnlinked(supply), letter))
  const countFields: [CountField, string][] = [['returned', 'Returned'], ['carried', 'Carry forward'], ['damaged', 'Damaged'], ['missing', 'Missing']]
  return <>
    <Card>
      <CardHeader><CardTitle>{editingId ? 'Edit fair closing' : 'Fair closing'}</CardTitle></CardHeader>
      <FormGrid>
        <Field label="Closing date"><input type="date" value={fairCloseDate} onChange={(event) => setFairCloseDate(event.target.value)} /></Field>
        <Field label="Carry forward to"><select value={nextFairId} onChange={(event) => setNextFairId(event.target.value)}><option value="">No next fair yet</option>{sortByName(fairs.filter((fair) => fair.id !== fairId), (fair) => fair.name).map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></Field>
        <Field label="Closing reason"><input required value={reason} onChange={(event) => setReason(event.target.value)} /></Field>
        {editingId && <Field label="Reason for correction"><input value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} /></Field>}
      </FormGrid>
      <div className="grid gap-3">
        <div className="grid gap-1"><h3 className="text-sm font-semibold">Where every copy went</h3><p className="text-sm text-muted-foreground">For each book, split the copies left at the fair into returned, carried to the next fair, damaged and missing. They must add up to the copies left.</p></div>
        {unlinkedCount > 0 && <Alert variant="warning">{unlinkedCount} supply record(s) have no matching book record. They are labeled Unlinked book supply below.</Alert>}
        <FilterBar><AlphabetFilter label="Book first letter" value={letter} onChange={setLetter} /></FilterBar>
        {visibleSupplies.length > 0 && <Table>
          <TableHeader><TableRow><TableHead>Book</TableHead>{countFields.map(([field, label]) => <TableHead key={field} className="text-right">{label}</TableHead>)}</TableRow></TableHeader>
          <TableBody>{visibleSupplies.map((supply) => {
            const count = closeCounts[supply.id] ?? { returned: 0, carried: stockRemaining[supply.id] ?? 0, damaged: 0, missing: 0 }
            const update = (field: CountField, value: number) => setCloseCounts((current) => ({ ...current, [supply.id]: { ...(current[supply.id] ?? count), [field]: Math.max(0, value) } }))
            const bookTitle = titleFor(supply)
            const mrp = `MRP ₹${(supplyPriceAtDate(supply, fairCloseDate).mrpPaise / 100).toFixed(2)}`
            const duplicate = visibleSupplies.some((other) => other.id !== supply.id && other.bookId === supply.bookId)
            const name = duplicate ? `${bookTitle ?? UNLINKED} (${mrp})` : bookTitle ?? UNLINKED
            return <TableRow className="close-row" key={supply.id}>
              <TableCell><span className="font-medium">{bookTitle ?? UNLINKED} <span className="font-normal text-muted-foreground">· {mrp} · {stockRemaining[supply.id] ?? 0} left</span></span>
                {!bookTitle && <span className="block text-xs text-muted-foreground">Book record unavailable · supply ID {supply.id}</span>}</TableCell>
              {countFields.map(([field, label]) => <TableCell key={field} className="text-right">
                <Input type="number" min="0" aria-label={`${label}: ${name}`} className="ml-auto w-24 text-right tabular-nums" value={count[field]} onChange={(event) => update(field, Number(event.target.value) || 0)} />
              </TableCell>)}
            </TableRow>
          })}</TableBody>
        </Table>}
        {supplies.length === 0 && <p className="text-sm text-muted-foreground">No book supplies.</p>}
        {supplies.length > 0 && visibleSupplies.length === 0 && <p className="text-sm text-muted-foreground">No supplies match this letter.</p>}
      </div>
      <CardFooter>
        {editingId && <Button variant="outline" onClick={() => { setEditingId(''); setCorrectionReason('') }}>Cancel edit</Button>}
        <Button disabled={alreadyClosed || (Boolean(editingId) && !correctionReason.trim())} onClick={() => void closeFair()}>{editingId ? 'Save fair close' : 'Post fair close'}</Button>
      </CardFooter>
    </Card>
    <Card>
      <CardHeader><CardTitle>Fair closing records</CardTitle></CardHeader>
      <AlphabetFilter label="Fair first letter" value={recordLetter} onChange={setRecordLetter} />
      {shownClosings.length > 0 && <Table>
        <TableHeader><TableRow><TableHead>Fair</TableHead><TableHead>Date</TableHead><TableHead>Carried to</TableHead><TableHead>Reason</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
        <TableBody>{sortByName(shownClosings, fairName).filter((close) => matchesAlphabetFilter(fairName(close), recordLetter)).map((close) => {
          const edits = auditsFor(auditLogs, 'FairClosing', close.id, ['fair-closing-edited', 'fair-closing-posted'])
          const name = `fair close of ${fairNames.get(close.fairId) ?? 'fair'}`
          return <TableRow key={close.id}>
            <TableCell><span className="font-medium">{fairNames.get(close.fairId) ?? 'Unknown fair'}</span>
              {edits.map((audit) => <span key={audit.id} className="block text-xs text-muted-foreground">{audit.operation === 'fair-closing-posted' ? 'Posted' : `Edited ${audit.createdAt.slice(0, 10)}`} · {audit.reason}</span>)}</TableCell>
            <TableCell className="whitespace-nowrap">{close.businessDate}</TableCell>
            <TableCell>{close.nextFairId ? fairNames.get(close.nextFairId) ?? 'Unknown fair' : 'No carry-forward fair'}</TableCell>
            <TableCell>{close.reason}</TableCell>
            <TableCell className="text-right whitespace-nowrap"><div className="flex items-center justify-end gap-1">
              <Button size="sm" variant="outline" onClick={() => startEdit(close)}>Edit</Button>
              <RowMenu label={name}>
                <DeleteButton as="menu" type="FairClosing" id={close.id} name={name} onError={setError} onDone={(done) => { if (editingId === close.id) { setEditingId(''); setCorrectionReason('') }; setMessage(done); void refresh() }} />
              </RowMenu>
            </div></TableCell>
          </TableRow>
        })}</TableBody>
      </Table>}
      {shownClosings.length === 0 && <p className="text-sm text-muted-foreground">No fair closings match this filter.</p>}
    </Card>
  </>
}
