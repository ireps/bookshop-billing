import { argon2id } from 'hash-wasm'

export const FORMAT_VERSION = 1
export const KDF_PARAMETERS = { memoryMiB: 19, passes: 2, parallelism: 1, saltBytes: 16 }

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value)
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

export function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length))
}

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer as ArrayBuffer
}

export function randomId(): string {
  return crypto.randomUUID()
}

export async function deriveKek(secret: string, salt: Uint8Array): Promise<CryptoKey> {
  const hash = await argon2id({
    password: secret,
    salt,
    hashLength: 32,
    memorySize: KDF_PARAMETERS.memoryMiB * 1024,
    iterations: KDF_PARAMETERS.passes,
    parallelism: KDF_PARAMETERS.parallelism,
    outputType: 'binary',
  })
  return crypto.subtle.importKey('raw', toArrayBuffer(hash as Uint8Array), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

export function hexToBytes(hex: string): Uint8Array {
  return Uint8Array.from(hex.match(/.{1,2}/g)?.map((pair) => parseInt(pair, 16)) ?? [])
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function wrapDek(dek: CryptoKey, kek: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey('raw', dek)
  const iv = randomBytes(12)
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv) }, kek, raw)
  return JSON.stringify({ iv: bytesToBase64(iv), data: bytesToBase64(new Uint8Array(ciphertext)) })
}

export async function unwrapDek(wrapped: string, kek: CryptoKey): Promise<CryptoKey> {
  const payload = JSON.parse(wrapped) as { iv: string; data: string }
  const raw = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(base64ToBytes(payload.iv)) },
    kek,
    toArrayBuffer(base64ToBytes(payload.data)),
  )
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

export async function createDek(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export async function encryptRecord(dek: CryptoKey, id: string, table: string, payload: unknown): Promise<{ iv96: string; ciphertextAndAuthTag: string }> {
  const iv = randomBytes(12)
  const aad = new TextEncoder().encode(JSON.stringify({ table, id, schemaVersion: FORMAT_VERSION, keyVersion: 1 }))
  const plaintext = new TextEncoder().encode(JSON.stringify(payload))
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toArrayBuffer(iv), additionalData: toArrayBuffer(aad) }, dek, toArrayBuffer(plaintext))
  return { iv96: bytesToBase64(iv), ciphertextAndAuthTag: bytesToBase64(new Uint8Array(ciphertext)) }
}

export async function decryptRecord(dek: CryptoKey, record: EncryptedRecordLike, table = 'encryptedRecords'): Promise<unknown> {
  const aad = new TextEncoder().encode(JSON.stringify({ table, id: record.id, schemaVersion: FORMAT_VERSION, keyVersion: record.keyVersion }))
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(base64ToBytes(record.iv96)), additionalData: toArrayBuffer(aad) },
    dek,
    toArrayBuffer(base64ToBytes(record.ciphertextAndAuthTag)),
  )
  return JSON.parse(new TextDecoder().decode(plaintext))
}

export interface EncryptedRecordLike {
  id: string
  keyVersion: number
  iv96: string
  ciphertextAndAuthTag: string
}
