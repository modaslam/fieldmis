import { useTranslation } from 'react-i18next'
import type { LocalStore } from '../sync/db'
import { discardRejected, listRejected } from '../sync/rejected'
import { syncNow } from '../sync/useSyncLoop'
import { useRejected } from '../sync/useSyncStatus'
import { refusalText } from './refusal'
import { formatDateTime } from './placeSettings'

/** Writes the server refused, with its reason, and a button to discard each. */
export default function RejectedPage({ db, onBack }: { db: LocalStore; onBack: () => void }) {
  const { t, i18n } = useTranslation()
  const rows = useRejected(db, listRejected)
  return (
    <section className="p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">{t('sync.rejectedTitle')}</h2>
        <button type="button" className="rounded border border-slate-300 px-3 py-2 text-sm" onClick={onBack}>
          {t('sync.back')}
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="mt-3 text-slate-600">{t('sync.noRejected')}</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {rows.map((r) => {
            const text = refusalText(t, i18n, r)
            return (
            <li key={r.seq} className="rounded border border-slate-200 p-3">
              <p className="font-medium">{text.table} · {formatDateTime(new Date(r.created_at), i18n.language)}</p>
              <p className="text-sm text-slate-700">{text.reason}</p>
              {text.detail && <p className="text-sm text-slate-600">{text.detail}</p>}
              <button
                type="button"
                className="mt-2 rounded border border-slate-300 px-3 py-2 text-sm"
                onClick={() => void discardRejected(db, r.seq!).then(syncNow)}
              >
                {t('sync.discard')}
              </button>
            </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
