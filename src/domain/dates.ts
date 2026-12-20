/** The device's local calendar date as YYYY-MM-DD. Unlike toISOString(), this does not roll back a day before 05:30 IST. */
export function todayLocal(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}
