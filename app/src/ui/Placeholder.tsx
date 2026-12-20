import { useTranslation } from 'react-i18next'
import PageHeader from './PageHeader'
import EmptyState from './EmptyState'

export default function Placeholder({ titleKey }: { titleKey: string }) {
  const { t } = useTranslation()
  return (
    <section className="px-4 md:px-8">
      <PageHeader title={t(titleKey)} />
      <EmptyState>{t('placeholder.soon')}</EmptyState>
    </section>
  )
}
