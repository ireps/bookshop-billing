import { deliverBackup } from '../../services/backup'
import { todayLocal } from '../../domain/dates'

/** "2026-12-20" → "20 Dec". */
export const shortDate = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

/** Saves a CSV through the share sheet or a download, like a backup file. */
export async function saveCsv(csv: string, name: string, onMessage: (text: string) => void) {
  // The byte-order mark lets Excel read ₹ and other non-English letters correctly.
  const result = await deliverBackup(new Blob([`\ufeff${csv}`], { type: 'text/csv' }), `${name}-${todayLocal()}.csv`)
  if (result !== 'cancelled') onMessage(`${name}.csv ${result === 'shared' ? 'shared' : 'downloaded'}.`)
}

