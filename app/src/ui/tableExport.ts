// Copy and download for any table on screen. Pure text writers first; the
// XLSX writer loads SheetJS only when it is asked for.

export type Cell = string | number | null
export type ColumnKind = 'text' | 'number' | 'date'

/** A value as CSV reads it: quoted when it holds a comma, a quote or a line break. */
export function csvCell(v: Cell): string {
  if (v === null) return ''
  const s = String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(header: string[], rows: Cell[][]): string {
  const lines = [header, ...rows].map((r) => r.map(csvCell).join(','))
  return lines.map((l) => `${l}\r\n`).join('')
}

/** Tab-separated, one row per line, for pasting into a spreadsheet. */
export function toTsv(header: string[], rows: Cell[][]): string {
  const clean = (v: Cell) => (v === null ? '' : String(v).replace(/[\t\r\n]+/g, ' '))
  return [header, ...rows].map((r) => r.map(clean).join('\t')).join('\n')
}

/**
 * `Stock balances` and a range become `stock-balances_2026-12-01_2026-12-19`.
 * Letters and digits of any script stay (report names are translated); every
 * other run of characters becomes one hyphen.
 */
export function reportFileName(report: string, from: string, to: string): string {
  const slug = report.toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '')
  return `${slug}_${from}_${to}`
}

const EXCEL_EPOCH = Date.UTC(1899, 11, 30)
const DAY_MS = 86_400_000

/**
 * An ISO day (yyyy-mm-dd) as Excel's day number. Written as a number with a
 * date format, the cell holds the whole day with no time and no time zone: a
 * Date object would be read in the device's zone and shift the day west of UTC.
 */
function isoToSerial(s: string): number {
  const [y, m, d] = s.split('-').map(Number)
  return (Date.UTC(y, m - 1, d) - EXCEL_EPOCH) / DAY_MS
}

/** An XLSX file: numbers stored as numbers, ISO days as dates, everything else as text. */
export async function toXlsx(header: string[], rows: Cell[][], kinds: ColumnKind[]): Promise<Uint8Array> {
  const XLSX = await import('xlsx')
  const body = rows.map((r) => r.map((v, i) => {
    if (v === null) return null
    if (kinds[i] === 'date') return isoToSerial(String(v))
    if (kinds[i] === 'number') return Number(v)
    return String(v)
  }))
  const ws = XLSX.utils.aoa_to_sheet([header, ...body])
  // the date columns' day numbers show as dates
  body.forEach((r, ri) => r.forEach((v, ci) => {
    if (v === null || kinds[ci] !== 'date') return
    const cell = ws[XLSX.utils.encode_cell({ r: ri + 1, c: ci })] as { z?: string } | undefined
    if (cell) cell.z = 'yyyy-mm-dd'
  }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Report')
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array
}

/** Starts a browser download of `bytes` or text under `name`. */
export function download(name: string, data: string | Uint8Array, type: string): void {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
