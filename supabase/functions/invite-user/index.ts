// Edge Function invite-user. SUPABASE_URL, SUPABASE_ANON_KEY and
// SUPABASE_SERVICE_ROLE_KEY are set by the platform; there are no other secrets.
import { createClient } from '@supabase/supabase-js'
import { corsHeaders } from '@supabase/supabase-js/cors'
import { handle } from './handler.ts'

const env = (k: string) => Deno.env.get(k) ?? ''

Deno.serve(async (req) => {
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' })
  const auth = req.headers.get('Authorization')
  if (!auth) return json(401, { error: 'not_signed_in' })
  const body = await req.json().catch(() => null)
  const opts = { auth: { autoRefreshToken: false, persistSession: false } }
  const result = await handle(body, {
    userDb: createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { ...opts, global: { headers: { Authorization: auth } } }),
    adminDb: createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), opts),
  })
  return json(result.status, result.body)
})
