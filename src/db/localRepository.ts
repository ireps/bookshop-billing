import Dexie from 'dexie'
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

  /**
   * Runs fn in one read-write IndexedDB transaction, so its reads and writes are atomic with respect to other saves.
   * Inside fn, await repository calls directly; awaiting another async helper that itself awaits can end the transaction early.
   */
  transaction<T>(fn: () => Promise<T>): Promise<T> {
    return db.transaction('rw', db.records, fn)
  }

  // Not an async function on purpose: returning Dexie's own promise keeps callers inside an open
  // transaction (see transaction()). Native async wrappers can make Dexie lose track of it.
  /** Throws if called outside transaction(); use it just before the writes of a check-then-write operation. */
  requireTransaction() {
    if (!Dexie.currentTransaction) throw new Error('Internal error: this save lost its database transaction. Nothing was saved.')
  }

  getAll(type?: EntityEnvelope['type']): Promise<EntityEnvelope[]> {
    const query = type ? db.records.where('type').equals(type).toArray() : db.records.toArray()
    return query.then((records) => records.map((record) => record.payload))
  }

  /** Records of one type that belong to one fair (they have a fairId), read through the [type+payload.fairId] index. */
  getByFair(type: EntityEnvelope['type'], fairId: string): Promise<EntityEnvelope[]> {
    return db.records.where('[type+payload.fairId]').equals([type, fairId]).toArray()
      .then((records) => records.map((record) => record.payload))
  }

  async delete(id: string) {
    await db.records.delete(id)
  }
}

/** The one repository the screens share, instead of creating a new one on every render. */
export const repository = new LocalRepository()
