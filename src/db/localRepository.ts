import { db, type LocalRecord } from './database'
import type { EntityEnvelope } from '../types/domain'

export function toLocalRecord(payload: EntityEnvelope, id = payload.id): LocalRecord {
  return { id, type: payload.type, updatedAt: new Date().toISOString(), payload }
}

export class LocalRepository {
  async put(payload: EntityEnvelope, id: string = payload.id) {
    await db.records.put(toLocalRecord(payload, id))
    return id
  }

  async putMany(payloads: Array<{ payload: EntityEnvelope; id?: string }>): Promise<string[]> {
    const records: LocalRecord[] = []
    const ids: string[] = []
    for (const item of payloads) {
      const id = item.id ?? item.payload.id ?? crypto.randomUUID()
      records.push(toLocalRecord(item.payload, id))
      ids.push(id)
    }
    await this.applyChanges(records, [])
    return ids
  }

  async applyChanges(records: LocalRecord[], deleteIds: string[]): Promise<void> {
    await db.transaction('rw', db.records, async () => {
      if (deleteIds.length) await db.records.bulkDelete(deleteIds)
      if (records.length) await db.records.bulkPut(records)
    })
  }

  async getAll(type?: EntityEnvelope['type']): Promise<EntityEnvelope[]> {
    const records = type ? await db.records.where('type').equals(type).toArray() : await db.records.toArray()
    return records.map((record) => record.payload)
  }

  async delete(id: string) {
    await db.records.delete(id)
  }
}
