import Dexie, { type Table } from 'dexie'

export interface VaultMetadata {
  vaultId: string
  formatVersion: number
  kdfAlgorithm: 'argon2id'
  kdfParameters: { memoryMiB: number; passes: number; parallelism: number; saltBytes: number }
  randomSalt: string
  recoverySalt: string
  wrappedDekByPassphrase: string
  wrappedDekByRecoveryPhrase: string
  keyVersion: number
  createdAt: string
}

export interface EncryptedRecord {
  id: string
  cryptoVersion: number
  keyVersion: number
  iv96: string
  ciphertextAndAuthTag: string
  updatedAt: string
}

export class AppDatabase extends Dexie {
  vaultMetadata!: Table<VaultMetadata, string>
  encryptedRecords!: Table<EncryptedRecord, string>

  constructor() {
    super('OnlyCartoonsBookshop')
    this.version(1).stores({
      vaultMetadata: 'vaultId',
      encryptedRecords: 'id, keyVersion, updatedAt',
    })
  }
}

export const db = new AppDatabase()
