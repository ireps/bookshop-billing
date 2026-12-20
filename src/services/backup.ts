import { db, type LocalRecord } from '../db/database'
import { ENTITY_TYPES } from '../types/domain'

interface BackupPackage {
  format: string
  formatVersion: number
  encryption: string
  createdAt: string
  records: LocalRecord[]
}

const knownTypes = new Set<string>(ENTITY_TYPES)

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validateRecords(records: unknown): LocalRecord[] {
  if (!Array.isArray(records)) throw new Error('Backup records are missing')
  records.forEach((record, index) => {
    const valid = isObject(record)
      && typeof record.id === 'string' && record.id !== ''
      && typeof record.type === 'string' && knownTypes.has(record.type)
      && typeof record.updatedAt === 'string'
      && isObject(record.payload)
      && record.payload.type === record.type
      && typeof record.payload.id === 'string' && record.payload.id !== ''
    if (!valid) throw new Error(`Backup record ${index + 1} is damaged or not a bookshop record. Nothing was restored.`)
  })
  return records as LocalRecord[]
}

async function readPackage(file: File): Promise<BackupPackage> {
  let data: unknown
  try { data = JSON.parse(await file.text()) } catch { throw new Error('This file is not a readable backup') }
  if (!isObject(data) || data.format !== 'OnlyCartoonsBackup' || data.formatVersion !== 2) throw new Error('This is not a supported local backup')
  if (data.encryption !== 'none') throw new Error('Encrypted backups are no longer supported')
  return { ...(data as unknown as BackupPackage), records: validateRecords(data.records) }
}

export class BackupService {
  async createLocalPackage(): Promise<Blob> {
    const records = await db.records.toArray()
    const packageData = {
      format: 'OnlyCartoonsBackup',
      formatVersion: 2,
      encryption: 'none',
      createdAt: new Date().toISOString(),
      appVersion: '1.0',
      records,
    }
    return new Blob([JSON.stringify(packageData)], { type: 'application/json' })
  }

  async previewAndValidate(file: File): Promise<{ fairCount: number; partnerCount: number; billCount: number; createdAt: string }> {
    const data = await readPackage(file)
    return {
      fairCount: data.records.filter((record) => record.type === 'Fair').length,
      partnerCount: data.records.filter((record) => record.type === 'Partner').length,
      billCount: data.records.filter((record) => record.type === 'SalesBill').length,
      createdAt: data.createdAt,
    }
  }

  /** Replaces all local data with the backup, but only after safetyBackup reports that a copy of the current data was saved. */
  async restore(file: File, options: { safetyBackup: () => Promise<boolean> }): Promise<void> {
    // safetyBackup resolves true only when a copy of the current data was saved and the user still wants to restore.
    const data = await readPackage(file)
    if (!await options.safetyBackup()) throw new Error('Restore stopped before replacing anything: the safety backup was not confirmed. Your current data is unchanged.')
    await db.transaction('rw', db.records, async () => {
      await db.records.clear()
      await db.records.bulkPut(data.records)
    })
  }
}

export type BackupDelivery = 'shared' | 'downloaded' | 'cancelled'

interface DownloadLink { href: string; download: string; click(): void }

const REVOKE_DELAY_MS = 60_000

/**
 * Hands a file (a backup or a CSV report) to the user. Uses the share sheet where files can be shared (iPad: Files, WhatsApp, AirDrop),
 * otherwise a download link that stays valid long enough for Safari to finish saving.
 */
export async function deliverBackup(
  blob: Blob,
  fileName: string,
  env: {
    navigator?: Navigator
    createLink?: () => DownloadLink
    /** Asked when the share sheet reports cancel; iPad Safari can do that even after the file was saved to Files. */
    confirmSaved?: () => boolean | Promise<boolean>
  } = {},
): Promise<BackupDelivery> {
  const nav = env.navigator ?? navigator
  const file = new File([blob], fileName, { type: blob.type || 'application/json' })
  if (typeof nav.share === 'function' && typeof nav.canShare === 'function' && nav.canShare({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: fileName })
      return 'shared'
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === 'AbortError') return (await env.confirmSaved?.()) ? 'shared' : 'cancelled'
      // NotAllowedError (for example, no recent tap) and others: fall back to a download.
    }
  }
  const url = URL.createObjectURL(blob)
  const link = env.createLink?.() ?? document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS)
  return 'downloaded'
}

/** Returns the chosen file and clears the picker, so choosing the same file again fires another change event. */
export function takeSelectedFile(input: { files: FileList | null; value: string }): File | undefined {
  const file = input.files?.[0]
  input.value = ''
  return file
}
