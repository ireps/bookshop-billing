import { db, type VaultMetadata } from '../db/database'
import {
  bytesToBase64,
  base64ToBytes,
  createDek,
  deriveKek,
  encryptRecord,
  randomBytes,
  randomId,
  unwrapDek,
  wrapDek,
  KDF_PARAMETERS,
  FORMAT_VERSION,
  decryptRecord,
} from './crypto'

const WORDS = [
  'amber','anchor','apple','atlas','basil','beacon','berry','bird','bloom','blue',
  'book','breeze','brick','bronze','cabin','cedar','cherry','cloud','copper','coral',
  'crane','dawn','delta','dream','earth','ember','field','flame','forest','garden',
  'glass','gold','grain','grove','harbor','hazel','hill','indigo','ivory','jade',
  'lake','lantern','leaf','lemon','light','linen','lotus','maple','marble','meadow',
  'mint','moon','moss','olive','orbit','pearl','pine','plum','river','rose',
  'ruby','sage','shell','silver','sky','stone','sun','table','terra','thistle',
  'tulip','valley','velvet','violet','water','wheat','willow','wind','winter','yard',
  'acorn','aerial','alpine','arch','arrow','autumn','bay','birch','canyon','clover',
  'comet','dove','fable','falcon','fern','fjord','flint','flower','fox','frost',
  'glacier','honey','iris','island','jewel','lark','lily','lunar','oak','ocean',
  'opal','orange','paper','path','petal','prairie','quartz','rain','reed','raven',
  'saffron','seed','shore','snow','solar','spice','spruce','star','stream','summit',
  'thyme','trail','tide','timber','topaz','trail','vine','wave','wood','zenith',
] as const

export function generateRecoveryPhrase(): string {
  return Array.from({ length: 12 }, () => WORDS[crypto.getRandomValues(new Uint32Array(1))[0] % WORDS.length]).join(' ')
}

export async function createVault(passphrase: string, pin: string, recoveryPhrase: string): Promise<{ dek: CryptoKey; metadata: VaultMetadata }> {
  if (pin.length !== 6 || !/^\d{6}$/.test(pin)) throw new Error('Finance PIN must be six digits')
  if (passphrase.trim().length < 12) throw new Error('Vault passphrase is too short')
  const dek = await createDek()
  const passSalt = randomBytes(KDF_PARAMETERS.saltBytes)
  const recoverySalt = randomBytes(KDF_PARAMETERS.saltBytes)
  const passKek = await deriveKek(passphrase, passSalt)
  const recoveryKek = await deriveKek(recoveryPhrase, recoverySalt)
  const wrappedDekByPassphrase = await wrapDek(dek, passKek)
  const wrappedDekByRecoveryPhrase = await wrapDek(dek, recoveryKek)
  const pinSalt = randomBytes(16)
  const pinHash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${bytesToBase64(pinSalt)}:${pin}`))
  const pinVerifier = bytesToBase64(new Uint8Array(pinHash))
  const metadata: VaultMetadata = {
    vaultId: randomId(),
    formatVersion: FORMAT_VERSION,
    kdfAlgorithm: 'argon2id',
    kdfParameters: KDF_PARAMETERS,
    randomSalt: bytesToBase64(passSalt),
    recoverySalt: bytesToBase64(recoverySalt),
    wrappedDekByPassphrase,
    wrappedDekByRecoveryPhrase,
    keyVersion: 1,
    createdAt: new Date().toISOString(),
  }
  await db.transaction('rw', db.vaultMetadata, db.encryptedRecords, async () => {
    await db.vaultMetadata.put(metadata)
    const id = 'finance-pin-verifier'
    const encrypted = await encryptRecord(dek, id, 'encryptedRecords', { salt: bytesToBase64(pinSalt), verifier: pinVerifier })
    await db.encryptedRecords.put({ id, cryptoVersion: FORMAT_VERSION, keyVersion: 1, updatedAt: new Date().toISOString(), ...encrypted })
  })
  return { dek, metadata }
}

export async function unlockWithPassphrase(passphrase: string): Promise<CryptoKey> {
  const metadata = await db.vaultMetadata.toCollection().first()
  if (!metadata) throw new Error('Vault is not initialized')
  const kek = await deriveKek(passphrase, base64ToBytes(metadata.randomSalt))
  return unwrapDek(metadata.wrappedDekByPassphrase, kek)
}

export async function unlockWithRecoveryPhrase(phrase: string): Promise<CryptoKey> {
  const metadata = await db.vaultMetadata.toCollection().first()
  if (!metadata) throw new Error('Vault is not initialized')
  const kek = await deriveKek(phrase.trim().toLowerCase(), base64ToBytes(metadata.recoverySalt))
  return unwrapDek(metadata.wrappedDekByRecoveryPhrase, kek)
}

export async function verifyFinancePin(dek: CryptoKey, pin: string): Promise<boolean> {
  const record = await db.encryptedRecords.get('finance-pin-verifier')
  if (!record) return false
  const payload = await decryptRecord(dek, record) as { salt: string; verifier: string }
  const pinHash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${payload.salt}:${pin}`))
  return bytesToBase64(new Uint8Array(pinHash)) === payload.verifier
}

export async function rotateVaultSecrets(dek: CryptoKey, newPassphrase: string, newRecoveryPhrase: string): Promise<void> {
  if (newPassphrase.trim().length < 12) throw new Error('Vault passphrase is too short')
  const metadata = await db.vaultMetadata.toCollection().first()
  if (!metadata) throw new Error('Vault is not initialized')
  const passSalt = randomBytes(KDF_PARAMETERS.saltBytes)
  const recoverySalt = randomBytes(KDF_PARAMETERS.saltBytes)
  const passKek = await deriveKek(newPassphrase, passSalt)
  const recoveryKek = await deriveKek(newRecoveryPhrase.trim().toLowerCase(), recoverySalt)
  metadata.randomSalt = bytesToBase64(passSalt)
  metadata.recoverySalt = bytesToBase64(recoverySalt)
  metadata.wrappedDekByPassphrase = await wrapDek(dek, passKek)
  metadata.wrappedDekByRecoveryPhrase = await wrapDek(dek, recoveryKek)
  await db.vaultMetadata.put(metadata)
}
