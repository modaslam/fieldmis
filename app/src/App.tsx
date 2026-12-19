import { useEffect } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { AuthProvider, useAuth } from './core/auth'
import { AccessProvider } from './core/AccessProvider'
import SignIn from './core/SignIn'
import Layout from './core/Layout'
import { useSyncLoop } from './sync/useSyncLoop'
import InstallExplainer from './core/InstallExplainer'
import { requestPersistentStorage } from './core/pwa'

// Dashboard reads are cached for a short while; each query sets its own freshness.
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 60_000, gcTime: 5 * 60_000, retry: 1, refetchOnWindowFocus: false } },
})

function Gate() {
  const { session, loading } = useAuth()
  const { t } = useTranslation()
  useSyncLoop(session?.user.id)
  const signedIn = Boolean(session)
  useEffect(() => {
    if (signedIn) void requestPersistentStorage()
  }, [signedIn])
  if (loading) return <p className="p-6">{t('layout.loading')}</p>
  return (
    <>
      <InstallExplainer />
      {session ? <Layout /> : <SignIn />}
    </>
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
        <QueryClientProvider client={queryClient}>
          <Gate />
        </QueryClientProvider>
      </AccessProvider>
    </AuthProvider>
  )
}
