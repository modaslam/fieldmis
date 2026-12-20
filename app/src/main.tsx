import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './core/i18n'
import '@fontsource/atkinson-hyperlegible-next/latin-400.css'
import '@fontsource/atkinson-hyperlegible-next/latin-500.css'
import '@fontsource/atkinson-hyperlegible-next/latin-600.css'
import './index.css'
import App from './App'

if (import.meta.env.VITE_E2E === '1') {
  void import('./core/e2eHook').then((m) => m.installE2EHook())
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
