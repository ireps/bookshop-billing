/** Paise as a plain rupee amount for spreadsheets: 123456 → "1234.56". */
export function rupees(paise: number): string {
  const sign = paise < 0 ? '-' : ''
  const abs = Math.abs(paise)
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`
}

const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/

function cell(value: string | number): string {
  if (typeof value === 'number') return String(value)
  // A cell starting with = + - @ (or a tab or carriage return) can run as a formula in Excel and Sheets; numbers like -15.00 are left alone.
  const text = /^[=+\-@\t\r]/.test(value) && !PLAIN_NUMBER.test(value) ? `'${value}` : value
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv(rows: Array<Array<string | number>>): string {
  return rows.map((row) => row.map(cell).join(',')).join('\n')
}
