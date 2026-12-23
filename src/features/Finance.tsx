import { defaultFair, rememberFair } from '../domain/currentFair'
import { useCameBack, useSessionState } from '../lib/useSessionState'
import type { EntityEnvelope } from '../types/domain'
import { useCallback, useEffect, useState } from 'react'
import { useAppStore } from '../stores/appStore'
import { repository } from '../db/localRepository'
import { SettingsService } from '../services/settings'
import PinLock from '../components/PinLock'
import Reports from './Reports'
import Toast from '../components/Toast'
import Field from '../components/Field'
import PageHeader from '../components/PageHeader'
import Tabs from '../components/Tabs'
import { Button } from '../components/ui/button'
import { sortByName } from '../domain/alphabetFilter'
import { useFinanceData } from './finance/useFinanceData'
import OverviewTab from './finance/OverviewTab'
import CollectionsTab from './finance/CollectionsTab'
import PartnerSharesTab from './finance/PartnerSharesTab'
import BooksPacksTab from './finance/BooksPacksTab'
import ExpensesTab from './finance/ExpensesTab'
import CashCheckTab from './finance/CashCheckTab'
import SettlementsTab from './finance/SettlementsTab'
import FairCloseTab from './finance/FairCloseTab'
import BackupTab from './finance/BackupTab'

type Fair = Extract<EntityEnvelope, { type: 'Fair' }>

type Tab = 'summary' | 'collections' | 'partners' | 'books' | 'reports' | 'cash' | 'expenses' | 'settlements' | 'close' | 'backup'
// Reports first; the day-to-day work after them.
const TABS: readonly (readonly [Tab, string])[] = [
  ['summary', 'Overview'], ['collections', 'Collections'], ['partners', 'Partner shares'], ['books', 'Books & packs'], ['reports', 'Statements'],
  ['cash', 'Cash check'], ['expenses', 'Expenses'], ['settlements', 'Settlements'], ['close', 'Fair close'], ['backup', 'Backup'],
]

export default function Finance({ onLock }: { onLock: () => void }) {
  // undefined while checking; the PIN only hides the screen, the data still loads underneath.
  const [hasPin, setHasPin] = useState<boolean>()
  const [unlocked, setUnlocked] = useState(false)
  useEffect(() => {
    let cancelled = false
    void new SettingsService(repository).hasPin().then((value) => { if (!cancelled) setHasPin(value) })
    return () => { cancelled = true }
  }, [])
  // Opened from a partner's page: start on their settlement or statement.
  const [partnerFocus, setPartnerFocus] = useState(() => useAppStore.getState().partnerFocus)
  const clearPartnerFocus = useAppStore((state) => state.clearPartnerFocus)
  useEffect(() => { clearPartnerFocus() }, [clearPartnerFocus])
  // Back from a partner's or book's page opens the same tab and fair again.
  const restore = useCameBack() && !partnerFocus
  const [tab, setTab] = useSessionState<Tab>('finance.tab', partnerFocus?.task === 'payment' ? 'settlements' : partnerFocus?.task === 'statement' ? 'reports' : 'summary', restore)
  // Opens on the remembered or newest open fair; "All fairs" is the empty choice.
  const [fairChoice, setFairChoice] = useSessionState<string | null>('finance.fair', null, restore)
  const [fairList, setFairList] = useState<Fair[]>()
  useEffect(() => {
    let cancelled = false
    void repository.getAll('Fair').then((fairs) => { if (!cancelled) setFairList(fairs as Fair[]) })
    return () => { cancelled = true }
  }, [])
  const fairId = fairChoice ?? (fairList ? defaultFair(fairList) : '')
  const setFairId = useCallback((next: string) => { rememberFair(next); setFairChoice(next) }, [setFairChoice])
  const data = useFinanceData(fairId)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const dismissMessage = useCallback(() => setMessage(''), [])
  const dismissError = useCallback(() => setError(''), [])
  const tabProps = { fairId, refresh: data.refresh, setMessage, setError }
  const scope = data.loadedFairId === null ? 'Loading…' : data.loadedFairId ? data.fairNames.get(data.loadedFairId) ?? 'This fair' : 'All fairs'

  if (hasPin === undefined) return <p className="text-sm text-muted-foreground">Loading…</p>
  if (hasPin && !unlocked) {
    const settings = new SettingsService(repository)
    return <>
      <PageHeader title="Finance" description="Reports on sales, collections and shares, and the day-to-day money work." />
      <PinLock verify={(pin) => settings.verifyPin(pin)} onUnlock={() => setUnlocked(true)} onReset={(confirmation) => settings.resetPin(confirmation)} />
    </>
  }

  return <>
    <div className="no-print"><PageHeader title="Finance" description="Reports on sales, collections and shares, and the day-to-day money work."
      actions={hasPin ? <Button variant="outline" onClick={onLock}>Lock Finance</Button> : undefined} /></div>
    <div className="grid gap-6">
      <div className="no-print flex flex-wrap items-end gap-4">
        <Field label="Active fair" className="w-full sm:w-44"><select value={fairId} onChange={(event) => setFairId(event.target.value)}><option value="">All fairs</option>{sortByName(data.fairs, (fair) => fair.name).map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></Field>
        <Tabs tabs={TABS} value={tab} onChange={(next) => { setTab(next); setPartnerFocus(null) }} label="Finance sections" />
      </div>
      <Toast message={message} error={error} onDismissMessage={dismissMessage} onDismissError={dismissError} />
      {tab === 'summary' && <OverviewTab report={data.report} split={data.profitSplit} allFairs={!fairId} scope={scope} onMessage={setMessage} />}
      {tab === 'collections' && <CollectionsTab report={data.report} scope={scope} onMessage={setMessage} />}
      {tab === 'partners' && <PartnerSharesTab report={data.report} scope={scope} onMessage={setMessage} />}
      {tab === 'books' && <BooksPacksTab report={data.report} scope={scope} onMessage={setMessage} />}
      {tab === 'expenses' && <ExpensesTab data={data} {...tabProps} />}
      {tab === 'cash' && <CashCheckTab data={data} setFairId={setFairId} {...tabProps} />}
      {tab === 'settlements' && <SettlementsTab data={data} {...tabProps} initialPartnerId={partnerFocus?.task === 'payment' ? partnerFocus.partnerId : ''} />}
      {tab === 'reports' && <Reports fairId={fairId} onMessage={setMessage} onError={setError} initialPartnerId={partnerFocus?.task === 'statement' ? partnerFocus.partnerId : ''} />}
      {tab === 'close' && <FairCloseTab data={data} setFairId={setFairId} {...tabProps} />}
      {tab === 'backup' && <BackupTab setMessage={setMessage} setError={setError} />}
    </div>
  </>
}
