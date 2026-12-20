import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useOnline } from '../sync/useSyncStatus'
import StatusDot from './StatusDot'

/** For pages that call the server directly: shows a plain notice when offline. */
export default function OnlineOnly({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const online = useOnline()
  if (online) return <>{children}</>
  return (
    <section className="px-4 py-8 md:px-8" role="status">
      <h2 className="flex items-center gap-3 text-20 font-semibold text-ink">
        <StatusDot tone="amber" />
        {t('sync.needsConnection')}
      </h2>
      <p className="mt-2 text-16 text-ink-2">{t('sync.needsConnectionHint')}</p>
    </section>
  )
}
