export function describeDifference(counted: number, expected: number): string {
  const difference = counted - expected
  if (difference === 0) return `Matches the expected ${expected}`
  return difference < 0 ? `${-difference} fewer than expected` : `${difference} more than expected`
}
