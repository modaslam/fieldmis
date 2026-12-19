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

/** `Stock balances` and a range become `stock-balances_2026-12-01_2026-12-19`. */
export function reportFileName(report: string, from: string, to: string): string {
  const slug = report.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return `${slug}_${from}_${to}`
}

/** An ISO day (yyyy-mm-dd) as a date at midnight UTC, so the day shows the same in every zone. */
function isoToDate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

/** An XLSX file: numbers stored as numbers, ISO days as dates, everything else as text. */
export async function toXlsx(header: string[], rows: Cell[][], kinds: ColumnKind[]): Promise<Uint8Array> {
  const XLSX = await import('xlsx')
  const body = rows.map((r) => r.map((v, i) => {
    if (v === null) return null
    if (kinds[i] === 'date') return isoToDate(String(v))
    if (kinds[i] === 'number') return Number(v)
    return String(v)
  }))
  const ws = XLSX.utils.aoa_to_sheet([header, ...body], { cellDates: true })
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
