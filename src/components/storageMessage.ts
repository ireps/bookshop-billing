import type { StorageProtection } from '../services/deviceStorage'

/** backupCurrent: a backup was taken within the reminder period, so unprotected storage is a note, not an error. */
export function storageMessage(status: StorageProtection | 'checking', backupCurrent = false) {
  const text = {
    checking: 'Checking storage protection…',
    granted: 'Storage is protected: the browser will not clear this app’s data on its own.',
    denied: 'Storage is not protected: the browser may clear this app’s data when space runs low. Back up often.',
    unsupported: 'This browser cannot protect storage. Back up often.',
  }[status]
  return backupCurrent && (status === 'denied' || status === 'unsupported') ? `${text} Your backup is up to date.` : text
}

export function storageClass(status: StorageProtection | 'checking', backupCurrent = false) {
  if (status === 'granted') return 'success'
  return status === 'checking' || backupCurrent ? '' : 'error'
}
