import { useTranslation } from 'react-i18next'
import Button from '../ui/Button'
import Notice from '../ui/Notice'
import PageHeader from '../ui/PageHeader'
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
    <section role="alertdialog" aria-labelledby="update-required-title" className="mx-auto max-w-[560px] px-4 pb-8 md:px-8 md:mx-0">
      <PageHeader title={<span id="update-required-title">{t('versionCheck.title')}</span>} />
      <p className="text-16 text-ink">{min ? t('versionCheck.body', { version: APP_VERSION, min }) : t('versionCheck.bodyNoMin', { version: APP_VERSION })}</p>
      {status.unsent > 0 ? (
        <div className="mt-6 space-y-3">
          <p className="text-16 font-medium text-ink">{t('versionCheck.unsent', { count: status.unsent })}</p>
          {status.offline && <Notice tone="amber">{t('versionCheck.offline')}</Notice>}
          <Button variant="primary" disabled={status.offline} onClick={() => syncNow()}>
            {t('versionCheck.sendNow')}
          </Button>
        </div>
      ) : (
        <p className="mt-6 text-16 text-ink-2">{t('versionCheck.allSent')}</p>
      )}
    </section>
  )
}
