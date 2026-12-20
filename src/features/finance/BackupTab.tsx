import { useState } from 'react'
import { BackupService, deliverBackup, takeSelectedFile } from '../../services/backup'
import { todayLocal } from '../../domain/dates'
import { useAppStore } from '../../stores/appStore'
import type { TabProps } from './shared'

export default function BackupTab({ setMessage, setError }: Pick<TabProps, 'setMessage' | 'setError'>) {
  const recordBackup = useAppStore((state) => state.recordBackup)
  const lastBackupAt = useAppStore((state) => state.lastBackupAt)
  const [preview, setPreview] = useState('')

  /** Creates a backup and hands it to the user. Returns how it was delivered; records the date unless cancelled. */
  async function saveBackup() {
    const blob = await new BackupService().createLocalPackage()
    const result = await deliverBackup(blob, `onlycartoons-${todayLocal()}.ocbackup`, {
      confirmSaved: () => window.confirm('Was the backup file saved or sent? Press OK if you saved it (for example to Files), or Cancel if you closed without saving.'),
    })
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
      const info = await service.previewAndValidate(file)
      setPreview(`Backup export date: ${info.createdAt} · Fairs ${info.fairCount} · Partners ${info.partnerCount} · Bills ${info.billCount}`)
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

  return <section className="panel form-grid"><h2>Plain local backup</h2><p className="full-row">This backup is not encrypted and contains sensitive business data. Store it securely outside this iPad.</p>{preview && <p className="full-row">{preview}</p>}<p className="full-row">{lastBackupAt ? `Last backup: ${todayLocal(new Date(lastBackupAt))}` : 'No backup has been made on this device yet.'}</p><button className="primary" onClick={() => void exportBackup()}>Create plain backup</button><label className="full-row">Restore backup<input type="file" accept=".ocbackup,application/json" onChange={(event) => { const file = takeSelectedFile(event.target); if (file) void restoreBackup(file) }} /></label></section>
}
