import type { Destination } from '../domain/routes'

/**
 * Each part of the app has its own colour: the menu icon, the page title's bar, and the tiles that lead there.
 * Full class names are written out so Tailwind keeps them.
 */
export const SECTION_COLOURS: Record<Destination, { icon: string; soft: string; active: string }> = {
  home: { icon: 'text-teal-600', soft: 'bg-teal-50 text-teal-700', active: 'side:bg-teal-50 text-teal-700' },
  sales: { icon: 'text-orange-600', soft: 'bg-orange-50 text-orange-700', active: 'side:bg-orange-50 text-orange-700' },
  bills: { icon: 'text-sky-600', soft: 'bg-sky-50 text-sky-700', active: 'side:bg-sky-50 text-sky-700' },
  inventory: { icon: 'text-amber-600', soft: 'bg-amber-50 text-amber-700', active: 'side:bg-amber-50 text-amber-700' },
  partners: { icon: 'text-violet-600', soft: 'bg-violet-50 text-violet-700', active: 'side:bg-violet-50 text-violet-700' },
  finance: { icon: 'text-emerald-600', soft: 'bg-emerald-50 text-emerald-700', active: 'side:bg-emerald-50 text-emerald-700' },
  settings: { icon: 'text-slate-600', soft: 'bg-slate-100 text-slate-700', active: 'side:bg-slate-100 text-slate-800' },
}

const AVATAR = ['bg-rose-100 text-rose-700', 'bg-orange-100 text-orange-700', 'bg-amber-100 text-amber-800', 'bg-lime-100 text-lime-800',
  'bg-emerald-100 text-emerald-700', 'bg-cyan-100 text-cyan-700', 'bg-sky-100 text-sky-700', 'bg-indigo-100 text-indigo-700',
  'bg-violet-100 text-violet-700', 'bg-fuchsia-100 text-fuchsia-700']

/** A steady colour for a name (a creator or publisher), so each one is easy to spot in long lists. */
export function avatarColour(name: string) {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return AVATAR[hash % AVATAR.length]
}
