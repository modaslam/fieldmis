import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import Button from '../ui/Button'
import TextField from '../ui/TextField'
import { useAuth } from './auth'
import BrandMark from './Brand'
import { useBrandName } from './brandName'
import LanguageSwitch from './LanguageSwitch'

export default function SignIn() {
  const { t } = useTranslation()
  const { signIn } = useAuth()
  const name = useBrandName()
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

  return (
    <main className="mx-auto min-h-screen w-full max-w-sm px-6 pt-[max(4.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <div className="mb-5"><BrandMark large /></div>
      <h1 className="text-26 font-semibold text-ink">{name}</h1>
      <p className="mb-9 text-16 text-ink-2">{t('auth.lead')}</p>
      <form onSubmit={submit} className="space-y-4">
        <TextField label={t('auth.login')} value={login} onChange={(e) => setLogin(e.target.value)}
          autoComplete="username" autoCapitalize="none" required />
        <TextField label={t('auth.password')} type="password" value={password}
          onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        {failed && <p role="alert" className="text-14 text-red">{t('auth.failed')}</p>}
        <Button type="submit" variant="primary" disabled={busy} className="mt-2 w-full">{t('auth.signIn')}</Button>
      </form>
      <p className="mt-5 text-14 text-ink-2">{t('auth.help')}</p>
      <div className="mt-10 border-t border-rule pt-4"><LanguageSwitch /></div>
    </main>
  )
}
