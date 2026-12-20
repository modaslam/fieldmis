import { useRegisterSW } from 'virtual:pwa-register/react'
import { useTranslation } from 'react-i18next'
import Button from '../ui/Button'
import Notice from '../ui/Notice'

/** Tells the user a new version is ready. It never reloads by itself, so a
 *  half-filled form is never lost; the user chooses when to update. */
export default function UpdatePrompt() {
  const { t } = useTranslation()
  const { needRefresh: [needRefresh, setNeedRefresh], updateServiceWorker } = useRegisterSW()
  if (!needRefresh) return null
  return (
    <div role="alert" className="flex items-center gap-2 px-4 py-2 md:px-8">
      <div className="min-w-0 flex-1">
        <Notice tone="amber" action={{ label: t('update.now'), onClick: () => void updateServiceWorker(true) }}>
          {t('update.ready')}
        </Notice>
      </div>
      <Button variant="quiet" onClick={() => setNeedRefresh(false)}>{t('update.later')}</Button>
    </div>
  )
}
