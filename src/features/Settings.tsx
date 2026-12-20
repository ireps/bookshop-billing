import { useCallback, useEffect, useMemo, useState } from 'react'
import { LocalRepository } from '../db/localRepository'
import { SettingsService, type AppSettings } from '../services/settings'
import { useAppStore } from '../stores/appStore'
import { todayLocal } from '../domain/dates'
import Toast from '../components/Toast'
import { storageClass, storageMessage } from '../components/storageMessage'

const percent = (bps: number) => String(bps / 100)
const toBps = (value: string) => Math.round(Number(value) * 100)

export default function Settings() {
  const repository = useMemo(() => new LocalRepository(), [])
  const service = useMemo(() => new SettingsService(repository), [repository])
  const { storageProtection, lastBackupAt, setShopName } = useAppStore()
  const [settings, setSettings] = useState<AppSettings>()
  const [shopName, setShopNameDraft] = useState('')
  const [discount, setDiscount] = useState('')
  const [share, setShare] = useState('')
  const [reminderDays, setReminderDays] = useState('')
  const [lowStock, setLowStock] = useState('')
  const [currentPin, setCurrentPin] = useState('')
  const [newPin, setNewPin] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const dismissMessage = useCallback(() => setMessage(''), [])
  const dismissError = useCallback(() => setError(''), [])

  useEffect(() => {
    let cancelled = false
    void service.get().then((loaded) => {
      if (cancelled) return
      setSettings(loaded)
      setShopNameDraft(loaded.shopName)
      setDiscount(percent(loaded.defaultDiscountBps))
      setShare(percent(loaded.defaultStoreShareBps))
      setReminderDays(String(loaded.backupReminderDays))
      setLowStock(String(loaded.lowStockThreshold))
    })
    return () => { cancelled = true }
  }, [service])

  async function save() {
    setError(''); setMessage('')
    // An emptied field would otherwise save as 0 (for example, turning low-stock alerts off without saying so).
    if ([shopName, discount, share, reminderDays, lowStock].some((value) => value.trim() === '')) {
      return setError('Fill in every setting before saving')
    }
    try {
      const saved = await service.save({
        shopName, defaultDiscountBps: toBps(discount), defaultStoreShareBps: toBps(share),
        backupReminderDays: Number(reminderDays), lowStockThreshold: Number(lowStock),
      })
      setSettings(saved)
      setShopName(saved.shopName)
      setMessage('Settings saved.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Settings not saved')
    }
  }

  async function changePin(action: 'set' | 'remove') {
    setError(''); setMessage('')
    try {
      if (action === 'remove') await service.removePin(currentPin)
      else await service.setPin(newPin, settings?.pinHash ? currentPin : undefined)
      setCurrentPin(''); setNewPin('')
      setMessage(action === 'remove' ? 'Finance PIN removed.' : 'Finance PIN set.')
      setSettings(await service.get())
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The PIN was not changed')
    }
  }

  const hasPin = Boolean(settings?.pinHash)
  return <>
    <header className="page-header"><div><p className="eyebrow">Shop set-up</p><h1>Settings</h1></div></header>
    <Toast message={message} error={error} onDismissMessage={dismissMessage} onDismissError={dismissError} />
    <section className="panel form-grid">
      <h2>Shop</h2>
      <label>Shop name<input required value={shopName} onChange={(event) => setShopNameDraft(event.target.value)} /></label>
      <label>Default fair discount (%)<input type="number" min="0" max="100" step="0.01" value={discount} onChange={(event) => setDiscount(event.target.value)} /></label>
      <label>Default OnlyCartoons share (%)<input type="number" min="0" max="100" step="0.01" value={share} onChange={(event) => setShare(event.target.value)} /></label>
      <label>Backup reminder (days)<input type="number" min="1" max="30" inputMode="numeric" value={reminderDays} onChange={(event) => setReminderDays(event.target.value)} /></label>
      <label>Low-stock alert at (copies)<input type="number" min="0" inputMode="numeric" value={lowStock} onChange={(event) => setLowStock(event.target.value)} /></label>
      <p className="full-row hint">The discount and share fill in new fairs and partners. A book’s own alert level, set under Partners → Supplies, wins over this one.</p>
      <button className="primary" disabled={!settings} onClick={() => void save()}>Save settings</button>
    </section>
    <section className="panel form-grid">
      <h2>Finance PIN</h2>
      <p className="full-row">{hasPin ? 'Finance is locked with a PIN.' : 'No PIN yet: anyone using this iPad can open Finance.'} The PIN hides the screen from helpers; it does not encrypt the data.</p>
      {settings?.pinResetAt && <p className="full-row error">The Finance PIN was reset without the old PIN on {todayLocal(new Date(settings.pinResetAt))}.</p>}
      {hasPin && <label>Current PIN<input type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={currentPin} onChange={(event) => setCurrentPin(event.target.value.replace(/\D/g, ''))} /></label>}
      <label>New PIN<input type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, ''))} placeholder="4 to 6 digits" /></label>
      <button className="primary" disabled={newPin.length < 4 || (hasPin && currentPin.length < 4)} onClick={() => void changePin('set')}>{hasPin ? 'Change PIN' : 'Set PIN'}</button>
      {hasPin && <button className="secondary" disabled={currentPin.length < 4} onClick={() => void changePin('remove')}>Remove PIN</button>}
    </section>
    <section className="panel">
      <h2>Data safety</h2>
      <p className={storageClass(storageProtection)}>{storageMessage(storageProtection)}</p>
      <p className={lastBackupAt ? '' : 'error'}>{lastBackupAt ? `Last backup: ${todayLocal(new Date(lastBackupAt))}` : 'No backup yet. Create one in Finance → Backup.'}</p>
    </section>
  </>
}
