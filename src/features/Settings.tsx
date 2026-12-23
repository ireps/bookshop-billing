import { useCallback, useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { repository } from '../db/localRepository'
import { SettingsService, backupDue, type AppSettings } from '../services/settings'
import { settingsFormSchema } from '../forms/schemas'
import { useAppStore } from '../stores/appStore'
import { todayLocal } from '../domain/dates'
import Toast from '../components/Toast'
import Field, { FormGrid } from '../components/Field'
import PageHeader from '../components/PageHeader'
import FairsTab from './partners/FairsTab'
import { usePartnersData } from './partners/usePartnersData'
import { ShieldAlert, ShieldCheck } from 'lucide-react'
import { Alert } from '../components/ui/alert'
import { Button } from '../components/ui/button'
import { Card, CardFooter, CardHeader, CardTitle } from '../components/ui/card'
import { storageClass, storageMessage } from '../components/storageMessage'

const service = new SettingsService(repository)
const percent = (bps: number) => String(bps / 100)
type SettingsForm = z.input<typeof settingsFormSchema>

function formValues(settings: AppSettings): SettingsForm {
  return {
    shopName: settings.shopName, discount: percent(settings.defaultDiscountBps), share: percent(settings.defaultStoreShareBps),
    reminderDays: String(settings.backupReminderDays), lowStock: String(settings.lowStockThreshold),
  }
}

export default function Settings() {
  const { storageProtection, lastBackupAt, setShopName } = useAppStore()
  const [settings, setSettings] = useState<AppSettings>()
  // Read the clock once, so rendering stays pure.
  const [openedAt] = useState(() => new Date())
  const [currentPin, setCurrentPin] = useState('')
  const [newPin, setNewPin] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const dismissMessage = useCallback(() => setMessage(''), [])
  const dismissError = useCallback(() => setError(''), [])
  const fairsData = usePartnersData()
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<SettingsForm, unknown, z.output<typeof settingsFormSchema>>({
    resolver: zodResolver(settingsFormSchema),
  })

  useEffect(() => {
    let cancelled = false
    void service.get().then((loaded) => {
      if (cancelled) return
      setSettings(loaded)
      reset(formValues(loaded))
    })
    return () => { cancelled = true }
  }, [reset])

  const save = handleSubmit(async (values) => {
    setError(''); setMessage('')
    try {
      const saved = await service.save(values)
      setSettings(saved)
      setShopName(saved.shopName)
      reset(formValues(saved))
      setMessage('Settings saved.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Settings not saved')
    }
  })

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
  const backupCurrent = settings ? !backupDue(lastBackupAt, openedAt, settings.backupReminderDays) : false
  const warn = storageClass(storageProtection, backupCurrent) === 'error' || !lastBackupAt
  return <div className="grid gap-6">
    <PageHeader title="Settings" description="Shop set-up" />
    <Toast message={message} error={error} onDismissMessage={dismissMessage} onDismissError={dismissError} />
    <Card>
      <form className="grid gap-4" noValidate onSubmit={(event) => void save(event)}>
        <CardHeader><CardTitle>Shop</CardTitle></CardHeader>
        <FormGrid>
          <Field label="Shop name" error={errors.shopName?.message}><input {...register('shopName')} /></Field>
          <Field label="Default fair discount (%)" error={errors.discount?.message}><input type="number" min="0" max="100" step="0.01" {...register('discount')} /></Field>
          <Field label="Default OnlyCartoons share (%)" error={errors.share?.message}><input type="number" min="0" max="100" step="0.01" {...register('share')} /></Field>
          <Field label="Backup reminder (days)" error={errors.reminderDays?.message}><input type="number" min="1" max="30" inputMode="numeric" {...register('reminderDays')} /></Field>
          <Field label="Low-stock alert at (copies)" error={errors.lowStock?.message}><input type="number" min="0" inputMode="numeric" {...register('lowStock')} /></Field>
        </FormGrid>
        <p className="text-sm text-muted-foreground">The discount and share fill in new fairs and partners. A book’s own alert level, set under Partners → Prices, wins over this one.</p>
        <CardFooter><Button type="submit" disabled={!settings || isSubmitting}>Save settings</Button></CardFooter>
      </form>
    </Card>
    {/* Fairs are set up here: a fair is about the whole shop, not one partner. */}
    <section aria-label="Fairs" className="grid gap-4">
      {/* New fairs start from the discount saved above, including one just saved. */}
      <FairsTab {...fairsData} defaults={settings ? { discount: String(settings.defaultDiscountBps / 100), share: String(settings.defaultStoreShareBps / 100) } : fairsData.defaults}
        shown={() => true} setMessage={setMessage} setError={setError} />
    </section>
    <Card>
      <CardHeader><CardTitle>Finance PIN</CardTitle></CardHeader>
      <p className="text-sm text-muted-foreground">{hasPin ? 'Finance is locked with a PIN.' : 'No PIN yet: anyone using this iPad can open Finance.'} The PIN hides the screen from helpers; it does not encrypt the data.</p>
      {settings?.pinResetAt && <Alert variant="warning">The Finance PIN was reset without the old PIN on {todayLocal(new Date(settings.pinResetAt))}.</Alert>}
      <FormGrid>
        {hasPin && <Field label="Current PIN"><input type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={currentPin} onChange={(event) => setCurrentPin(event.target.value.replace(/\D/g, ''))} /></Field>}
        <Field label="New PIN"><input type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, ''))} placeholder="4 to 6 digits" /></Field>
      </FormGrid>
      <CardFooter>
        {hasPin && <Button variant="outline" disabled={currentPin.length < 4} onClick={() => void changePin('remove')}>Remove PIN</Button>}
        <Button disabled={newPin.length < 4 || (hasPin && currentPin.length < 4)} onClick={() => void changePin('set')}>{hasPin ? 'Change PIN' : 'Set PIN'}</Button>
      </CardFooter>
    </Card>
    <Card>
      <CardHeader><CardTitle>Data safety</CardTitle></CardHeader>
      <Alert variant={warn ? 'warning' : 'default'} className="grid-cols-[auto_1fr] gap-x-3">
        {warn ? <ShieldAlert className="size-5 text-warning" aria-hidden /> : <ShieldCheck className="size-5 text-success" aria-hidden />}
        <div className="grid gap-1">
          <p>{storageMessage(storageProtection, backupCurrent)}</p>
          <p className={lastBackupAt ? 'text-muted-foreground' : ''}>{lastBackupAt ? `Last backup: ${todayLocal(new Date(lastBackupAt))}` : 'No backup yet. Create one in Finance → Backup.'}</p>
        </div>
      </Alert>
    </Card>
  </div>
}
