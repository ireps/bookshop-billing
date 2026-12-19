import { db, type VaultMetadata } from '../db/database'
import { decryptRecord } from '../security/crypto'

export class BackupService {
  async createEncryptedPackage(): Promise<Blob> {
    const metadata = await db.vaultMetadata.toArray()
    const records = await db.encryptedRecords.toArray()
    const packageData = {
      format: 'OnlyCartoonsBackup',
      formatVersion: 1,
      createdAt: new Date().toISOString(),
      appVersion: '1.0',
      vaultMetadata: metadata,
      encryptedRecords: records,
    }
    return new Blob([JSON.stringify(packageData)], { type: 'application/vnd.onlycartoons.ocbackup' })
  }

  async previewAndValidate(file: File, dek?: CryptoKey): Promise<{ fairCount: number; partnerCount: number; billCount: number; createdAt: string }> {
    const text = await file.text()
    const data = JSON.parse(text) as {
      format: string; formatVersion: number; createdAt: string;
      vaultMetadata: VaultMetadata[]; encryptedRecords: unknown[];
    }
    if (data.format !== 'OnlyCartoonsBackup' || data.formatVersion !== 1) throw new Error('This is not a supported encrypted backup')
    if (!Array.isArray(data.vaultMetadata) || data.vaultMetadata.length !== 1) throw new Error('Backup vault metadata is missing or invalid')
    if (!Array.isArray(data.encryptedRecords)) throw new Error('Backup records are missing')
    let fairCount = 0
    let partnerCount = 0
    let billCount = 0
    if (dek) {
      for (const record of data.encryptedRecords as Array<{ id: string; keyVersion: number; iv96: string; ciphertextAndAuthTag: string }>) {
        try {
          const payload = await decryptRecord(dek, record) as { type?: string }
          if (payload.type === 'Fair') fairCount++
          if (payload.type === 'Partner') partnerCount++
          if (payload.type === 'SalesBill') billCount++
        } catch {
          throw new Error('The backup contains a record that fails authenticated decryption')
        }
      }
    }
    return { fairCount, partnerCount, billCount, createdAt: data.createdAt }
  }

  async restore(file: File): Promise<void> {
    const data = JSON.parse(await file.text()) as { vaultMetadata: VaultMetadata[]; encryptedRecords: unknown[] }
    await db.transaction('rw', db.vaultMetadata, db.encryptedRecords, async () => {
      await db.vaultMetadata.clear()
      await db.encryptedRecords.clear()
      await db.vaultMetadata.bulkPut(data.vaultMetadata)
      await db.encryptedRecords.bulkPut(data.encryptedRecords as Array<{ id: string; cryptoVersion: number; keyVersion: number; iv96: string; ciphertextAndAuthTag: string; updatedAt: string }>)
    })
  }
}
