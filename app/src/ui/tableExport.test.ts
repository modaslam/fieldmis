import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { csvCell, reportFileName, toCsv, toTsv, toXlsx, type ColumnKind } from './tableExport'

describe('csvCell', () => {
  it('quotes a value with a comma', () => {
    expect(csvCell('a, b')).toBe('"a, b"')
  })

  it('doubles quotes inside a quoted value', () => {
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
  })

  it('quotes a value with a line break', () => {
    expect(csvCell('line one\nline two')).toBe('"line one\nline two"')
    expect(csvCell('a\r\nb')).toBe('"a\r\nb"')
  })

  it('leaves plain text, numbers and empty cells as they are', () => {
    expect(csvCell('plain')).toBe('plain')
    expect(csvCell(12.5)).toBe('12.5')
    expect(csvCell(null)).toBe('')
  })
})

describe('toCsv', () => {
  it('writes the header and every row, escaped, with CRLF line ends', () => {
    expect(toCsv(['Name', 'Note'], [['Rice, brown', 'said "ok"'], ['Oats', 'two\nlines']]))
      .toBe('Name,Note\r\n"Rice, brown","said ""ok"""\r\nOats,"two\nlines"\r\n')
  })
})

describe('toTsv', () => {
  it('separates cells with tabs and keeps each row on one line', () => {
    expect(toTsv(['Day', 'Served'], [['2026-12-01', 40], ['2026-12-02', 'a\tb\nc']]))
      .toBe('Day\tServed\n2026-12-01\t40\n2026-12-02\ta b c')
  })
})

describe('reportFileName', () => {
  it('carries the report name and the date range, without characters a file name cannot hold', () => {
    expect(reportFileName('Stock balances', '2026-12-01', '2026-12-19')).toBe('stock-balances_2026-12-01_2026-12-19')
  })
})

describe('toXlsx', () => {
  const kinds: ColumnKind[] = ['date', 'text', 'number']
  const header = ['Day', 'Place, name', 'Served']
  const rows = [['2026-12-01', 'Kitchen "A", north', 40.5]]

  async function readBack() {
    const bytes = await toXlsx(header, rows, kinds)
    const wb = XLSX.read(bytes, { type: 'array', cellDates: true })
    return wb.Sheets[wb.SheetNames[0]]
  }

  it('writes numbers as numbers', async () => {
    const sheet = await readBack()
    expect(sheet.C2.t).toBe('n')
    expect(sheet.C2.v).toBe(40.5)
  })

  it('writes dates as dates', async () => {
    const sheet = await readBack()
    expect(sheet.A2.t).toBe('d')
    expect(sheet.A2.v).toBeInstanceOf(Date)
    expect((sheet.A2.v as Date).toISOString().slice(0, 10)).toBe('2026-12-01')
  })

  it('keeps text as text, commas and quotes included', async () => {
    const sheet = await readBack()
    expect(sheet.B2.t).toBe('s')
    expect(sheet.B2.v).toBe('Kitchen "A", north')
    expect(sheet.B1.v).toBe('Place, name')
  })
})
