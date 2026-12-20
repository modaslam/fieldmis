import { StrictMode, lazy, Suspense } from 'react'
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

// The parts gallery (T42) at /gallery: in development and in the end-to-end
// test build only. Both flags are fixed at build time, so a release build
// drops the branch and the gallery code with it.
const Gallery = (import.meta.env.DEV || import.meta.env.VITE_E2E === '1') && location.pathname === '/gallery'
  ? lazy(() => import('./ui/Gallery'))
  : null

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {Gallery ? <Suspense><Gallery /></Suspense> : <App />}
  </StrictMode>,
)
