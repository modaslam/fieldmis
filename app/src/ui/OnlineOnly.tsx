import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useOnline } from '../sync/useSyncStatus'

/** For pages that call the server directly: shows a plain notice when offline. */
export default function OnlineOnly({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const online = useOnline()
  if (online) return <>{children}</>
  return (
    <section className="p-4" role="status">
      <h2 className="text-xl font-semibold">{t('sync.needsConnection')}</h2>
      <p className="mt-2 text-slate-600">{t('sync.needsConnectionHint')}</p>
    </section>
  )
}
