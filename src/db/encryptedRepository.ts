import { db, type EncryptedRecord } from './database'
import { decryptRecord, encryptRecord, randomId } from '../security/crypto'
import type { EntityEnvelope } from '../types/domain'

export class EncryptedRepository {
  private dek: CryptoKey
  constructor(dek: CryptoKey) { this.dek = dek }

  async put(payload: EntityEnvelope, id = randomId()) {
    const encrypted = await encryptRecord(this.dek, id, 'encryptedRecords', payload)
    const record: EncryptedRecord = {
      id,
      cryptoVersion: 1,
      keyVersion: 1,
      iv96: encrypted.iv96,
      ciphertextAndAuthTag: encrypted.ciphertextAndAuthTag,
      updatedAt: new Date().toISOString(),
    }
    await db.encryptedRecords.put(record)
    return id
  }

  async putMany(payloads: Array<{ payload: EntityEnvelope; id?: string }>): Promise<string[]> {
    const records: EncryptedRecord[] = []
    const ids: string[] = []
    for (const item of payloads) {
      const id = item.id ?? randomId()
      const encrypted = await encryptRecord(this.dek, id, 'encryptedRecords', item.payload)
      records.push({
        id,
        cryptoVersion: 1,
        keyVersion: 1,
        iv96: encrypted.iv96,
        ciphertextAndAuthTag: encrypted.ciphertextAndAuthTag,
        updatedAt: new Date().toISOString(),
      })
      ids.push(id)
    }
    await db.transaction('rw', db.encryptedRecords, async () => {
      await db.encryptedRecords.bulkPut(records)
    })
    return ids
  }

  async getAll(type?: EntityEnvelope['type']): Promise<EntityEnvelope[]> {
    const records = await db.encryptedRecords.toArray()
    const entities: EntityEnvelope[] = []
    for (const record of records) {
      if (record.id === 'finance-pin-verifier') continue
      try {
        const payload = await decryptRecord(this.dek, record) as EntityEnvelope
        if (!type || payload.type === type) entities.push(payload)
      } catch {
        throw new Error(`Encrypted record ${record.id} failed authentication`)
      }
    }
    return entities
  }

  async delete(id: string) {
    await db.encryptedRecords.delete(id)
  }
}
