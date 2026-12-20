import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import Button from './Button'
import { download, toCsv, toTsv, toXlsx, type Cell, type ColumnKind } from './tableExport'

export interface Column<T> {
  key: string
  header: string
  kind: ColumnKind
  /** The value exported; also shown unless `render` is given. */
  value: (row: T) => Cell
  render?: (row: T) => ReactNode
  right?: boolean
  /** A unit column (kg, l): narrow and faint, straight after its figure. */
  unit?: boolean
}

export interface DataTableProps<T> {
  testId: string
  columns: Column<T>[]
  /** Every row behind the view, not only the ones on screen: exports take all of them. */
  rows: T[]
  rowKey: (row: T, index: number) => string
  rowProps?: (row: T) => { className?: string; 'data-testid'?: string }
  /** Base name of the download, without extension; see reportFileName. */
  fileName: string
}

/** A table with Copy (tab-separated), CSV and XLSX buttons over the same rows. */
export default function DataTable<T>({ testId, columns, rows, rowKey, rowProps, fileName }: DataTableProps<T>) {
  const { t } = useTranslation()
  const [status, setStatus] = useState('')
  const header = columns.map((c) => c.header)
  const data = (): Cell[][] => rows.map((r) => columns.map((c) => c.value(r)))

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(toTsv(header, data()))
      setStatus(t('table.copied'))
    } catch {
      setStatus(t('table.copyFailed'))
    }
  }
  const csv = () => download(`${fileName}.csv`, toCsv(header, data()), 'text/csv;charset=utf-8')
  const xlsx = async () => {
    const bytes = await toXlsx(header, data(), columns.map((c) => c.kind))
    download(`${fileName}.xlsx`, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  }

  const align = (c: Column<T>) => (c.unit ? 'w-9 pl-1.5 text-left' : c.right ? 'text-right' : 'text-left')
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label={t('table.exports')}>
        <Button size="small" onClick={() => void copy()}>{t('table.copy')}</Button>
        <Button size="small" onClick={csv}>{t('table.csv')}</Button>
        <Button size="small" onClick={() => void xlsx()}>{t('table.xlsx')}</Button>
        <span role="status" className="text-14 text-ink-2">{status}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-15 text-ink" data-testid={testId}>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className={`border-b border-rule pt-2.5 pb-1.5 text-13 font-normal text-ink-3 ${align(c)}`}>{c.header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={rowKey(r, i)} {...rowProps?.(r)}>
                {columns.map((c) => (
                  <td key={c.key} className={`border-b border-rule py-2.5 ${align(c)} ${c.unit ? 'text-ink-3' : ''}`}>
                    {c.render ? c.render(r) : c.value(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
