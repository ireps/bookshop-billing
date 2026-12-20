export function matchesAlphabetFilter(name: string, letter: string) {
  return letter === '' || name.trim().charAt(0).toUpperCase() === letter
}

export function sortByName<T>(items: readonly T[], getName: (item: T) => string): T[] {
  return [...items].sort((a, b) => getName(a).trim().localeCompare(getName(b).trim(), undefined, { sensitivity: 'base' }))
}
