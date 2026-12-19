import { useEffect } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { AuthProvider, useAuth } from './core/auth'
import { AccessProvider } from './core/AccessProvider'
import SignIn from './core/SignIn'
import Layout from './core/Layout'
import { useSyncLoop } from './sync/useSyncLoop'
import InstallExplainer from './core/InstallExplainer'
import { requestPersistentStorage } from './core/pwa'
import { queryClientFor } from './core/queryClient'

function Gate() {
  const { session, loading } = useAuth()
  const { t } = useTranslation()
  useSyncLoop(session?.user.id)
  const signedIn = Boolean(session)
  useEffect(() => {
    if (signedIn) void requestPersistentStorage()
  }, [signedIn])
  if (loading) return <p className="p-6">{t('layout.loading')}</p>
  // One query cache per signed-in user: another user on this phone starts empty.
  return (
    <QueryClientProvider client={queryClientFor(session?.user.id ?? null)}>
      <InstallExplainer />
      {session ? <Layout /> : <SignIn />}
    </QueryClientProvider>
  )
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
