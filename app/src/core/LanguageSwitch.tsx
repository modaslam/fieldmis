import { useTranslation } from 'react-i18next'
import Select from '../ui/Select'
import { languageChoiceKey, resources } from './i18n'

// Lists every locale file in src/locales; hidden while there is only one.
export default function LanguageSwitch() {
  const { t, i18n } = useTranslation()
  const langs = Object.keys(resources)
  if (langs.length < 2) return null
  return (
    <Select label={t('layout.language')} className="w-40 [&>label]:sr-only [&_select]:h-12 [&_select]:text-15" value={i18n.resolvedLanguage}
      onChange={(e) => { localStorage.setItem(languageChoiceKey, e.target.value); void i18n.changeLanguage(e.target.value) }}>
      {langs.map((l) => <option key={l} value={l}>{t(`language.${l}`, { defaultValue: l })}</option>)}
    </Select>
  )
}
