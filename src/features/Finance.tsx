import { useCallback, useEffect, useState } from 'react'
import { repository } from '../db/localRepository'
import { SettingsService } from '../services/settings'
import PinLock from '../components/PinLock'
import Reports from './Reports'
import Toast from '../components/Toast'
import { sortByName } from '../domain/alphabetFilter'
import { useFinanceData } from './finance/useFinanceData'
import MoneyTab from './finance/MoneyTab'
import PartnerBalancesTab from './finance/PartnerBalancesTab'
import ExpensesTab from './finance/ExpensesTab'
import SettlementsTab from './finance/SettlementsTab'
import FairCloseTab from './finance/FairCloseTab'
import BackupTab from './finance/BackupTab'

type Tab = 'summary' | 'partners' | 'expenses' | 'settlements' | 'reports' | 'close' | 'backup'
const TABS: readonly (readonly [Tab, string])[] = [['summary', 'Money'], ['partners', 'Partner balances'], ['expenses', 'Expenses'], ['settlements', 'Settlements'], ['reports', 'Reports'], ['close', 'Fair close'], ['backup', 'Backup']]

export default function Finance({ onLock }: { onLock: () => void }) {
  // undefined while checking; the PIN only hides the screen, the data still loads underneath.
  const [hasPin, setHasPin] = useState<boolean>()
  const [unlocked, setUnlocked] = useState(false)
  useEffect(() => {
    let cancelled = false
    void new SettingsService(repository).hasPin().then((value) => { if (!cancelled) setHasPin(value) })
    return () => { cancelled = true }
  }, [])
  const [tab, setTab] = useState<Tab>('summary')
  const [fairId, setFairId] = useState('')
  const data = useFinanceData(fairId)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const dismissMessage = useCallback(() => setMessage(''), [])
  const dismissError = useCallback(() => setError(''), [])
  const tabProps = { fairId, refresh: data.refresh, setMessage, setError }

  if (hasPin === undefined) return <p>Loading…</p>
  if (hasPin && !unlocked) {
    const settings = new SettingsService(repository)
    return <>
      <header className="page-header"><div><p className="eyebrow">Financial area</p><h1>Finance</h1></div></header>
      <PinLock verify={(pin) => settings.verifyPin(pin)} onUnlock={() => setUnlocked(true)} onReset={(confirmation) => settings.resetPin(confirmation)} />
    </>
  }

  return <>
    <header className="page-header no-print"><div><p className="eyebrow">Financial area</p><h1>Finance</h1></div>{hasPin && <button className="secondary" onClick={onLock}>Lock Finance</button>}</header>
    <label className="fair-select no-print">Active fair<select value={fairId} onChange={(event) => setFairId(event.target.value)}><option value="">All fairs</option>{sortByName(data.fairs, (fair) => fair.name).map((fair) => <option value={fair.id} key={fair.id}>{fair.name}</option>)}</select></label>
    <div className="segmented finance-tabs no-print">
      {TABS.map(([key, label]) => <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}</button>)}
    </div>
    <Toast message={message} error={error} onDismissMessage={dismissMessage} onDismissError={dismissError} />
    {tab === 'summary' && <MoneyTab summary={data.summary} />}
    {tab === 'partners' && <PartnerBalancesTab partners={data.partners} balances={data.balances} />}
    {tab === 'expenses' && <ExpensesTab data={data} {...tabProps} />}
    {tab === 'settlements' && <SettlementsTab data={data} setFairId={setFairId} {...tabProps} />}
    {tab === 'reports' && <Reports fairId={fairId} onMessage={setMessage} onError={setError} />}
    {tab === 'close' && <FairCloseTab data={data} setFairId={setFairId} {...tabProps} />}
    {tab === 'backup' && <BackupTab setMessage={setMessage} setError={setError} />}
  </>
}
