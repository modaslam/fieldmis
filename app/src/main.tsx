import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './core/i18n'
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
