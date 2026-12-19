import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

export const defaultLanguage = 'en'
/** Where the person's own pick from the language switch is kept on the device. */
export const languageChoiceKey = 'fieldmis.language'

// Every src/locales/<code>.json is a language.
const files = import.meta.glob<Record<string, unknown>>('../locales/*.json', { eager: true, import: 'default' })
export const resources = Object.fromEntries(
  Object.entries(files).map(([path, translation]) => [path.match(/([^/]+)\.json$/)![1], { translation }]),
)

void i18n.use(initReactI18next).init({
  resources,
  lng: defaultLanguage,
  fallbackLng: defaultLanguage,
  interpolation: { escapeValue: false },
})

export default i18n
