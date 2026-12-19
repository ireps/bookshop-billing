import { db, type LocalRecord } from '../db/database'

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
    const data = JSON.parse(await file.text()) as {
      format: string
      formatVersion: number
      encryption: string
      createdAt: string
      records: LocalRecord[]
    }
    if (data.format !== 'OnlyCartoonsBackup' || data.formatVersion !== 2) throw new Error('This is not a supported local backup')
    if (data.encryption !== 'none') throw new Error('Encrypted backups are no longer supported')
    if (!Array.isArray(data.records)) throw new Error('Backup records are missing')
    return {
      fairCount: data.records.filter((record) => record.type === 'Fair').length,
      partnerCount: data.records.filter((record) => record.type === 'Partner').length,
      billCount: data.records.filter((record) => record.type === 'SalesBill').length,
      createdAt: data.createdAt,
    }
  }

  async restore(file: File): Promise<void> {
    const data = JSON.parse(await file.text()) as { records: LocalRecord[] }
    await db.transaction('rw', db.records, async () => {
      await db.records.clear()
      await db.records.bulkPut(data.records)
    })
  }
}
