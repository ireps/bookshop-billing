function normalise(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/** True when every word of the query appears somewhere in the given texts (case and accents ignored). */
export function matchesSearch(query: string, ...texts: string[]): boolean {
  const words = normalise(query).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const haystack = normalise(texts.join(' '))
  return words.every((word) => haystack.includes(word))
}
