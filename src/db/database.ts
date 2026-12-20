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
    this.version(3).stores({
      records: 'id, type, updatedAt',
    }).upgrade(async (transaction) => {
      const records = transaction.table('records')
      const allRecords = await records.toArray() as LocalRecord[]
      for (const record of allRecords) {
        const previousId = record.id
        if (typeof record.payload.id === 'string' && record.id !== record.payload.id) {
          record.id = record.payload.id
        }
        if (record.type === 'BookSupply') {
          const supply = record.payload as Extract<EntityEnvelope, { type: 'BookSupply' }>
          if (supply.salePricePaise === undefined) {
            supply.salePricePaise = Math.floor(supply.mrpPaise * 0.9)
            record.updatedAt = new Date().toISOString()
          }
        }
        if (previousId !== record.id) await records.delete(previousId)
        await records.put(record)
      }
      const bills = allRecords
        .map((record) => record.payload)
        .filter((payload): payload is Extract<EntityEnvelope, { type: 'SalesBill' }> => payload.type === 'SalesBill')
      const counters = new Map<string, Extract<EntityEnvelope, { type: 'BillBookCounter' }>>()
      for (const bill of bills) {
        const number = Number(bill.billNumber)
        const key = `${bill.fairId}:${bill.billBookCode}`
        const existing = counters.get(key)
        if (Number.isSafeInteger(number) && number >= 0 && (!existing || number >= existing.nextNumber)) {
          counters.set(key, {
            type: 'BillBookCounter',
            id: `bill-counter:${key}`,
            fairId: bill.fairId,
            billBookCode: bill.billBookCode,
            nextNumber: number + 1,
            updatedAt: new Date().toISOString(),
          })
        }
      }
      for (const counter of counters.values()) {
        await records.put({ id: counter.id, type: counter.type, updatedAt: counter.updatedAt, payload: counter } satisfies LocalRecord)
      }
    })
    // Lets screens read one fair's bills, movements and so on without loading every record.
    this.version(4).stores({
      records: 'id, type, updatedAt, [type+payload.fairId]',
    })
  }
}

export const db = new AppDatabase()
