import { describe, expect, it } from 'vitest'
import { base64ToBytes, createDek, decryptRecord, encryptRecord } from '../src/security/crypto'

describe('encrypted record envelope', () => {
  it('encrypts, decrypts and rejects tampered ciphertext', async () => {
    const dek = await createDek()
    const id = 'test-record'
    const encrypted = await encryptRecord(dek, id, 'encryptedRecords', { secret: 'partner-name' })
    const record = { id, keyVersion: 1, ...encrypted }
    await expect(decryptRecord(dek, record)).resolves.toEqual({ secret: 'partner-name' })

    const tampered = base64ToBytes(record.ciphertextAndAuthTag)
    tampered[0] ^= 1
    let encoded = ''
    for (const byte of tampered) encoded += String.fromCharCode(byte)
    record.ciphertextAndAuthTag = btoa(encoded)
    await expect(decryptRecord(dek, record)).rejects.toBeDefined()
  })
})
