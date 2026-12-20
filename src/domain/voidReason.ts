export const VOID_REASON_PRESETS = ['Wrong book', 'Customer cancelled', 'Duplicate entry'] as const
export const OTHER_VOID_REASON = 'Other'

/** The reason saved with a void: the preset, plus any details. 'Other' needs details. */
export function voidReason(preset: string, details: string): string {
  const extra = details.trim()
  if (!preset) return ''
  if (preset === OTHER_VOID_REASON) return extra
  return extra ? `${preset}: ${extra}` : preset
}
