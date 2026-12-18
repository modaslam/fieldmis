import { useTranslation } from 'react-i18next'
import type { LocalStore } from '../sync/db'
import { discardRejected, listRejected } from '../sync/rejected'
import { syncNow } from '../sync/useSyncLoop'
import { useRejected } from '../sync/useSyncStatus'

/** Writes the server refused, with its reason, and a button to discard each. */
export default function RejectedPage({ db, onBack }: { db: LocalStore; onBack: () => void }) {
  const { t } = useTranslation()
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
          {rows.map((r) => (
            <li key={r.seq} className="rounded border border-slate-200 p-3">
              <p className="font-medium">{r.table} · {new Date(r.created_at).toLocaleString()}</p>
              <p className="text-sm text-slate-700">{r.result?.reason ?? t('sync.noReason')}</p>
              {r.result?.detail && <p className="text-sm text-slate-600">{r.result.detail}</p>}
              <button
                type="button"
                className="mt-2 rounded border border-slate-300 px-3 py-2 text-sm"
                onClick={() => void discardRejected(db, r.seq!).then(syncNow)}
              >
                {t('sync.discard')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
