import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

export default function App() {
  const { t } = useTranslation()

  useEffect(() => {
    document.title = t('app.name')
  }, [t])

  return <h1 className="p-6 text-2xl font-semibold">{t('app.name')}</h1>
}
