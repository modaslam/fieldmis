import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { AuthProvider, useAuth } from './core/auth'
import { AccessProvider } from './core/AccessProvider'
import SignIn from './core/SignIn'
import Layout from './core/Layout'
import { useSyncLoop } from './sync/useSyncLoop'

function Gate() {
  const { session, loading } = useAuth()
  const { t } = useTranslation()
  useSyncLoop(session?.user.id)
  if (loading) return <p className="p-6">{t('layout.loading')}</p>
  return session ? <Layout /> : <SignIn />
}

export default function App() {
  const { t } = useTranslation()
  useEffect(() => {
    document.title = t('app.name')
  }, [t])
  return (
    <AuthProvider>
      <AccessProvider>
        <Gate />
      </AccessProvider>
    </AuthProvider>
  )
}
