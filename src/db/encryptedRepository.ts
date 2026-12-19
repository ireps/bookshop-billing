import { db, type LocalRecord } from './database'
import type { EntityEnvelope } from '../types/domain'

export class EncryptedRepository {
  async put(payload: EntityEnvelope, id: string = crypto.randomUUID()) {
    const record: LocalRecord = {
      id,
      type: payload.type,
      updatedAt: new Date().toISOString(),
      payload,
    }
    await db.records.put(record)
    return id
  }

  async putMany(payloads: Array<{ payload: EntityEnvelope; id?: string }>): Promise<string[]> {
    const records: LocalRecord[] = []
    const ids: string[] = []
    for (const item of payloads) {
      const id = item.id ?? crypto.randomUUID()
      records.push({
        id,
        type: item.payload.type,
        updatedAt: new Date().toISOString(),
        payload: item.payload,
      })
      ids.push(id)
    }
    await db.transaction('rw', db.records, async () => {
      await db.records.bulkPut(records)
    })
    return ids
  }

  async getAll(type?: EntityEnvelope['type']): Promise<EntityEnvelope[]> {
    const records = type ? await db.records.where('type').equals(type).toArray() : await db.records.toArray()
    return records.map((record) => record.payload)
  }

  async delete(id: string) {
    await db.records.delete(id)
  }
}
