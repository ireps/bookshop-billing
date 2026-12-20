import { describe, expect, it } from 'vitest'
import { matchesAlphabetFilter, sortByName } from '../src/domain/alphabetFilter'

describe('alphabet filtering and sorting', () => {
  it('matches names by their first letter, case-insensitively', () => {
    expect(matchesAlphabetFilter('  atlas book', 'A')).toBe(true)
    expect(matchesAlphabetFilter('Book', 'A')).toBe(false)
    expect(matchesAlphabetFilter('Book', '')).toBe(true)
  })

  it('sorts names alphabetically without mutating the input', () => {
    const records = [{ name: 'zebra' }, { name: 'Atlas' }, { name: 'book' }]

    expect(sortByName(records, (record) => record.name).map((record) => record.name)).toEqual(['Atlas', 'book', 'zebra'])
    expect(records.map((record) => record.name)).toEqual(['zebra', 'Atlas', 'book'])
  })
})
