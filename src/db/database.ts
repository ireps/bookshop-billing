import Dexie, { type Table } from 'dexie'

import type { EntityEnvelope } from '../types/domain'

export interface LocalRecord {
  id: string
  type: EntityEnvelope['type']
  updatedAt: string
  payload: EntityEnvelope
}

export class AppDatabase extends Dexie {
  records!: Table<LocalRecord, string>

  constructor() {
    super('OnlyCartoonsBookshop')
    this.version(1).stores({
      vaultMetadata: 'vaultId',
      encryptedRecords: 'id, keyVersion, updatedAt',
    })
    this.version(2).stores({
      vaultMetadata: null,
      encryptedRecords: null,
      records: 'id, type, updatedAt',
    })
  }
}

export const db = new AppDatabase()
