import type { StorageProtection } from '../services/deviceStorage'

export function storageMessage(status: StorageProtection | 'checking') {
  return {
    checking: 'Checking storage protection…',
    granted: 'Storage is protected: the browser will not clear this app’s data on its own.',
    denied: 'Storage is not protected: the browser may clear this app’s data when space runs low. Back up often.',
    unsupported: 'This browser cannot protect storage. Back up often.',
  }[status]
}

export function storageClass(status: StorageProtection | 'checking') {
  return status === 'granted' ? 'success' : status === 'checking' ? '' : 'error'
}
