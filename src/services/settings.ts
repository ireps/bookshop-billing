import type { LocalRepository } from '../db/localRepository'
export interface AppSettings { shopName: string; defaultDiscountBps: number; defaultStoreShareBps: number; backupReminderDays: number; lowStockThreshold: number; pinHash: string | null; pinSalt: string | null; pinResetAt: string | null }
export const DEFAULT_SETTINGS: AppSettings = { shopName: '', defaultDiscountBps: 0, defaultStoreShareBps: 0, backupReminderDays: 0, lowStockThreshold: 0, pinHash: null, pinSalt: null, pinResetAt: null }
export function backupDue(_lastBackupAt: string | null, _now: Date, _days: number): boolean { throw new Error('Not implemented') }
export class SettingsService {
  constructor(_repository: LocalRepository) {}
  async get(): Promise<AppSettings> { throw new Error('Not implemented') }
  async save(_changes: Partial<AppSettings>): Promise<AppSettings> { throw new Error('Not implemented') }
  async hasPin(): Promise<boolean> { throw new Error('Not implemented') }
  async verifyPin(_pin: string): Promise<boolean> { throw new Error('Not implemented') }
  async setPin(_pin: string, _currentPin?: string): Promise<void> { throw new Error('Not implemented') }
  async removePin(_currentPin: string): Promise<void> { throw new Error('Not implemented') }
  async resetPin(_confirmation: string): Promise<void> { throw new Error('Not implemented') }
}
