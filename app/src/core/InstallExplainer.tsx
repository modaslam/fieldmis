import { useTranslation } from 'react-i18next'
import { currentDevice, needsInstallExplainer } from './pwa'
import BrandMark from './Brand'

/** Blocks the app on an iPhone until it is added to the home screen. */
export default function InstallExplainer() {
  const { t } = useTranslation()
  if (!needsInstallExplainer(currentDevice())) return null
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="install-title"
      className="fixed inset-0 z-50 overflow-y-auto bg-paper px-6 pt-[max(4.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] text-ink">
      <div className="mx-auto max-w-sm">
        <div className="mb-5"><BrandMark large /></div>
        <h1 id="install-title" className="text-26 font-semibold">{t('install.title')}</h1>
        <p className="mt-2 text-16 text-ink-2">{t('install.why')}</p>
        <ol className="mt-6 border-t border-ink">
          {['install.step1', 'install.step2', 'install.step3'].map((k, i) => (
            <li key={k} className="grid min-h-14 grid-cols-[2rem_1fr] items-center gap-x-2 border-b border-rule py-3 text-17">
              <span className="text-ink-3">{i + 1}</span>
              <span>{t(k)}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}
