import type { TFunction, i18n as I18n } from 'i18next'
import type { OutboxRecord } from '../sync/db'

// sync_push answers a refused write with fixed codes: a reason, and sometimes
// a detail (a database check, or a table's write rule). Only codes with a
// translation are shown; anything else (an older or newer server, or a
// developer message about a malformed write) gets generic words, so no
// untranslated server text reaches the screen.

export interface RefusalText {
  table: string
  reason: string
  detail: string | null
}

export function refusalText(t: TFunction, i18n: Pick<I18n, 'exists'>, record: OutboxRecord): RefusalText {
  const known = (key: string) => i18n.exists(key)
  const tableKey = `sync.table.${record.table}`
  const reasonKey = `sync.reason.${record.result?.reason ?? ''}`
  const detailKey = `sync.detail.${record.result?.detail ?? ''}`
  return {
    table: known(tableKey) ? t(tableKey) : t('sync.table.other'),
    reason: record.result?.reason ? (known(reasonKey) ? t(reasonKey) : t('sync.reason.other')) : t('sync.noReason'),
    detail: record.result?.detail && known(detailKey) ? t(detailKey) : null,
  }
}
