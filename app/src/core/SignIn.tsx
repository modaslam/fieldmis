import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from './auth'

export default function SignIn() {
  const { t } = useTranslation()
  const { signIn } = useAuth()
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setFailed((await signIn(login, password)) !== null)
    setBusy(false)
  }

  const field = 'mt-1 w-full rounded border border-slate-300 p-3 text-base'
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center p-6">
      <h1 className="mb-6 text-2xl font-semibold">{t('app.name')}</h1>
      <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm font-medium">
          {t('auth.login')}
          <input className={field} value={login} onChange={(e) => setLogin(e.target.value)}
            autoComplete="username" autoCapitalize="none" required />
        </label>
        <label className="block text-sm font-medium">
          {t('auth.password')}
          <input className={field} type="password" value={password}
            onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </label>
        {failed && <p role="alert" className="text-sm text-red-700">{t('auth.failed')}</p>}
        <button type="submit" disabled={busy}
          className="w-full rounded bg-slate-900 p-3 text-base font-medium text-white disabled:opacity-50">
          {t('auth.signIn')}
        </button>
      </form>
    </main>
  )
}
