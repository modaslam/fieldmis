import { useTranslation } from 'react-i18next'
import { APP_VERSION } from '../sync/appVersion'
import type { SyncStatus } from '../sync/useSyncStatus'
import { syncNow } from '../sync/useSyncLoop'

/** Shown instead of every screen when the server says this app version is
 *  too old. Nothing new can be entered, but what is waiting on the phone can
 *  still be sent, so an update never costs an entry. */
export default function UpdateRequired({ status }: { status: SyncStatus }) {
  const { t } = useTranslation()
  const min = status.updateRequired?.minVersion
  return (
    <section role="alertdialog" aria-labelledby="update-required-title" className="space-y-3 p-4">
      <h1 id="update-required-title" className="text-xl font-semibold">{t('versionCheck.title')}</h1>
      <p>{min ? t('versionCheck.body', { version: APP_VERSION, min }) : t('versionCheck.bodyNoMin', { version: APP_VERSION })}</p>
      {status.unsent > 0 ? (
        <>
          <p className="font-medium">{t('versionCheck.unsent', { count: status.unsent })}</p>
          {status.offline && <p className="text-amber-900">{t('versionCheck.offline')}</p>}
          <button type="button" className="min-h-12 rounded bg-slate-900 px-4 text-white disabled:opacity-50"
            disabled={status.offline} onClick={() => syncNow()}>
            {t('versionCheck.sendNow')}
          </button>
        </>
      ) : (
        <p>{t('versionCheck.allSent')}</p>
      )}
    </section>
  )
}
