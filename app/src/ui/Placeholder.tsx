import { useTranslation } from 'react-i18next'

export default function Placeholder({ titleKey }: { titleKey: string }) {
  const { t } = useTranslation()
  return (
    <section className="p-4">
      <h2 className="text-xl font-semibold">{t(titleKey)}</h2>
      <p className="mt-2 text-slate-600">{t('placeholder.soon')}</p>
    </section>
  )
}
