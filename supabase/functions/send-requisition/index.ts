// Edge Function send-requisition. Secrets (supabase secrets set):
//   RESEND_API_KEY   the email provider's key; not needed in dry-run
//   EMAIL_FROM       sender address, e.g. "Orders <orders@example.org>"
//   PROGRAMME_NAME   optional; else the name of the top place
//   EMAIL_DRY_RUN    "true" logs the email instead of sending it (local runs, tests)
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are set by the platform.
import { createClient } from '@supabase/supabase-js'
import { corsHeaders } from '@supabase/supabase-js/cors'
import { handle, type Mailer } from './handler.ts'

const env = (k: string) => Deno.env.get(k) ?? ''
const dryRun = env('EMAIL_DRY_RUN').toLowerCase() === 'true'

const dryRunMailer: Mailer = (mail) => {
  console.log(`[dry-run] email to ${mail.to}: ${mail.subject}\n${mail.html}`)
  return Promise.resolve({ ok: true })
}

const resendMailer: Mailer = async (mail) => {
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env('RESEND_API_KEY')}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': mail.idempotencyKey,
      },
      body: JSON.stringify({ from: mail.from, to: [mail.to], subject: mail.subject, html: mail.html }),
    })
    if (res.ok) return { ok: true }
    const detail = (await res.json().catch(() => null)) as { message?: string } | null
    return { ok: false, error: `${res.status} ${detail?.message ?? res.statusText}`.slice(0, 500) }
  } catch (e) {
    return { ok: false, error: String(e instanceof Error ? e.message : e).slice(0, 500) }
  }
}

Deno.serve(async (req) => {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' })
  const auth = req.headers.get('Authorization')
  if (!auth) return json(401, { error: 'not_signed_in' })
  if (!dryRun && (!env('RESEND_API_KEY') || !env('EMAIL_FROM'))) return json(500, { error: 'email_not_configured' })

  const body = await req.json().catch(() => null)
  const opts = { auth: { autoRefreshToken: false, persistSession: false } }
  const result = await handle(body, {
    userDb: createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { ...opts, global: { headers: { Authorization: auth } } }),
    adminDb: createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), opts),
    mailer: dryRun ? dryRunMailer : resendMailer,
    from: env('EMAIL_FROM') || 'dry-run@example.invalid',
    programmeName: env('PROGRAMME_NAME'),
    dryRun,
  })
  return json(result.status, result.body)
})
