import { useRegisterSW } from 'virtual:pwa-register/react'
import { useTranslation } from 'react-i18next'

/** Tells the user a new version is ready. It never reloads by itself, so a
 *  half-filled form is never lost; the user chooses when to update. */
export default function UpdatePrompt() {
  const { t } = useTranslation()
  const { needRefresh: [needRefresh, setNeedRefresh], updateServiceWorker } = useRegisterSW()
  if (!needRefresh) return null
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 border-b border-sky-200 bg-sky-50 px-3 py-2 text-sm">
      <span>{t('update.ready')}</span>
      <button type="button" className="rounded bg-sky-700 px-3 py-2 text-white" onClick={() => void updateServiceWorker(true)}>
        {t('update.now')}
      </button>
      <button type="button" className="rounded border border-slate-300 px-3 py-2" onClick={() => setNeedRefresh(false)}>
        {t('update.later')}
      </button>
    </div>
  )
}
