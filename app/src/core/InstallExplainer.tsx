import { useTranslation } from 'react-i18next'
import { currentDevice, needsInstallExplainer } from './pwa'

/** Blocks the app on an iPhone until it is added to the home screen. */
export default function InstallExplainer() {
  const { t } = useTranslation()
  if (!needsInstallExplainer(currentDevice())) return null
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="install-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-white p-6">
      <div className="max-w-sm space-y-3">
        <h1 id="install-title" className="text-xl font-semibold">{t('install.title')}</h1>
        <p>{t('install.why')}</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>{t('install.step1')}</li>
          <li>{t('install.step2')}</li>
          <li>{t('install.step3')}</li>
        </ol>
      </div>
    </div>
  )
}
