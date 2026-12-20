import { useTranslation } from 'react-i18next'

/** The programme name from the client's config (set at build time); the app name if the config has none. */
export function useBrandName(): string {
  const { t } = useTranslation()
  return (import.meta.env.VITE_BRAND_NAME as string | undefined) || t('app.name')
}
