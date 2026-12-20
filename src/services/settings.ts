import { LocalRepository, toLocalRecord } from '../db/localRepository'
import { todayLocal } from '../domain/dates'
import type { EntityEnvelope } from '../types/domain'

export interface AppSettings {
  shopName: string
  defaultDiscountBps: number
  defaultStoreShareBps: number
  /** Remind on Home once the last backup is this many days old. */
  backupReminderDays: number
  /** Low-stock alert level for supplies that have no level of their own. */
  lowStockThreshold: number
  pinHash: string | null
  pinSalt: string | null
  /** Set when the PIN was removed without the old PIN, so the owner can see it happened. */
  pinResetAt: string | null
}

export type ShopSettings = Pick<AppSettings, 'shopName' | 'defaultDiscountBps' | 'defaultStoreShareBps' | 'backupReminderDays' | 'lowStockThreshold'>

export const DEFAULT_SETTINGS: AppSettings = {
  shopName: 'OnlyCartoons',
  defaultDiscountBps: 1000,
  defaultStoreShareBps: 5000,
  backupReminderDays: 1,
  lowStockThreshold: 2,
  pinHash: null,
  pinSalt: null,
  pinResetAt: null,
}

export const PIN_RESET_CONFIRMATION = 'RESET PIN'

type SettingsRecord = Extract<EntityEnvelope, { type: 'Settings' }>

function daysBetween(fromDate: string, toDate: string) {
  return Math.round((Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86_400_000)
}

/** True when there has never been a backup, or the last one is at least `days` calendar days old (local dates). */
export function backupDue(lastBackupAt: string | null, now: Date, days: number): boolean {
  if (!lastBackupAt) return true
  const last = new Date(lastBackupAt)
  if (Number.isNaN(last.getTime())) return true
  return daysBetween(todayLocal(last), todayLocal(now)) >= days
}

const isBps = (value: unknown) => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 10_000
const isWhole = (value: unknown, min: number, max: number) => Number.isInteger(value) && (value as number) >= min && (value as number) <= max
const isOptionalText = (value: unknown) => value === null || typeof value === 'string'

/** What each stored setting must look like; anything else (for example from an odd backup) falls back to the default. */
const VALID: Record<keyof AppSettings, (value: unknown) => boolean> = {
  shopName: (value) => typeof value === 'string' && value.trim() !== '',
  defaultDiscountBps: isBps,
  defaultStoreShareBps: isBps,
  backupReminderDays: (value) => isWhole(value, 1, 30),
  lowStockThreshold: (value) => isWhole(value, 0, 1000),
  pinHash: isOptionalText,
  pinSalt: isOptionalText,
  pinResetAt: isOptionalText,
}

function validate(settings: AppSettings) {
  if (!VALID.shopName(settings.shopName)) throw new Error('Enter a shop name')
  if (!VALID.defaultDiscountBps(settings.defaultDiscountBps)) throw new Error('Default discount must be between 0% and 100%')
  if (!VALID.defaultStoreShareBps(settings.defaultStoreShareBps)) throw new Error('Default share must be between 0% and 100%')
  if (!VALID.backupReminderDays(settings.backupReminderDays)) throw new Error('Backup reminder must be 1 to 30 days')
  if (!VALID.lowStockThreshold(settings.lowStockThreshold)) throw new Error('Low-stock alert must be a whole number from 0 to 1000')
}

async function hashPin(pin: string, salt: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${pin}`))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function newSalt() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Shop-wide settings, kept in the database (so they travel with backups) as one Settings record.
 * The Finance PIN only hides the screen from helpers; it is stored as a salted hash, not encrypted data.
 */
export class SettingsService {
  private repository: LocalRepository
  constructor(repository: LocalRepository) { this.repository = repository }

  async get(): Promise<AppSettings> {
    const record = (await this.repository.getAll('Settings') as SettingsRecord[]).find((item) => item.id === 'app')
    const stored = typeof record?.value === 'object' && record.value !== null ? record.value as Partial<AppSettings> : {}
    const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS }
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]) {
      if (VALID[key](stored[key])) merged[key] = stored[key]
    }
    // A hash without its salt can never be checked; treat it as no PIN rather than lock Finance for good.
    if (!merged.pinHash || !merged.pinSalt) { merged.pinHash = null; merged.pinSalt = null }
    return merged as unknown as AppSettings
  }

  async save(changes: Partial<ShopSettings>): Promise<AppSettings> {
    const next = { ...await this.get(), ...changes }
    if (typeof next.shopName === 'string') next.shopName = next.shopName.trim()
    validate(next)
    await this.write(next)
    return next
  }

  async hasPin() {
    return Boolean((await this.get()).pinHash)
  }

  async verifyPin(pin: string) {
    const settings = await this.get()
    if (!settings.pinHash || !settings.pinSalt) return false
    return await hashPin(pin, settings.pinSalt) === settings.pinHash
  }

  async setPin(pin: string, currentPin?: string) {
    if (!/^\d{4,6}$/.test(pin)) throw new Error('The PIN must be 4 to 6 digits')
    const settings = await this.get()
    if (settings.pinHash && !(currentPin !== undefined && await this.verifyPin(currentPin))) {
      throw new Error('Enter the current PIN correctly to change it')
    }
    const pinSalt = newSalt()
    await this.write({ ...settings, pinSalt, pinHash: await hashPin(pin, pinSalt) })
  }

  async removePin(currentPin: string) {
    if (!await this.verifyPin(currentPin)) throw new Error('Enter the current PIN correctly to remove it')
    await this.write({ ...await this.get(), pinHash: null, pinSalt: null })
  }

  /** For a forgotten PIN: removes it without the old one, and records that it happened. */
  async resetPin(confirmation: string) {
    if (confirmation.trim() !== PIN_RESET_CONFIRMATION) throw new Error(`Type ${PIN_RESET_CONFIRMATION} to confirm`)
    const before = await this.get()
    const now = new Date().toISOString()
    const after = { ...before, pinHash: null, pinSalt: null, pinResetAt: now }
    const audit: Extract<EntityEnvelope, { type: 'AuditLog' }> = {
      type: 'AuditLog', id: crypto.randomUUID(), entityType: 'Settings', entityId: 'app', operation: 'finance-pin-reset',
      beforeSnapshot: { hadPin: Boolean(before.pinHash) }, afterSnapshot: { hadPin: false },
      reason: 'Finance PIN reset without the old PIN', createdAt: now,
    }
    await this.repository.applyChanges([this.record(after), toLocalRecord(audit, audit.id)], [])
  }

  private record(settings: AppSettings) {
    const record: SettingsRecord = { type: 'Settings', id: 'app', key: 'app', value: settings, updatedAt: new Date().toISOString() }
    return toLocalRecord(record, record.id)
  }

  private async write(settings: AppSettings) {
    await this.repository.applyChanges([this.record(settings)], [])
  }
}
