import { useTranslation } from 'react-i18next'
import Select from '../ui/Select'
import { languageChoiceKey, resources } from './i18n'

// Lists every locale file in src/locales; hidden while there is only one.
export default function LanguageSwitch({ hideLabel = true, dense = false, className = 'w-40' }: { hideLabel?: boolean; dense?: boolean; className?: string }) {
  const { t, i18n } = useTranslation()
  const langs = Object.keys(resources)
  if (langs.length < 2) return null
  return (
    <Select label={t('layout.language')} hideLabel={hideLabel} dense={dense} className={className} value={i18n.resolvedLanguage}
      onChange={(e) => { localStorage.setItem(languageChoiceKey, e.target.value); void i18n.changeLanguage(e.target.value) }}>
      {langs.map((l) => <option key={l} value={l}>{t(`language.${l}`, { defaultValue: l })}</option>)}
    </Select>
  )
}
