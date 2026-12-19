// send-requisition: the whole decision, with its database clients and mailer
// passed in so it runs the same in the Edge Function and in tests.
//
//   userDb   acts as the caller (their JWT): who they are, what they may see,
//            and the status move to `sent`, made through sync_push like any other
//            write, so the database rules and the audit log see the caller.
//   adminDb  service role: reads the vendor, items and place words to render the
//            email once the caller is cleared, and writes outbound_message,
//            which no signed-in user can write.
import type { SupabaseClient } from '@supabase/supabase-js'
import { renderRequisitionEmail } from './render.ts'

export interface Mail {
  from: string
  to: string
  subject: string
  html: string
  /** The same key on a retry makes the provider send once. */
  idempotencyKey: string
}
export type Mailer = (mail: Mail) => Promise<{ ok: true } | { ok: false; error: string }>

export interface Deps {
  userDb: SupabaseClient
  adminDb: SupabaseClient
  mailer: Mailer
  from: string
  /** Programme name for the email; when empty, the name of the top place. */
  programmeName?: string
  dryRun: boolean
}

export interface Result {
  status: number
  body: Record<string, unknown>
}

const fail = (status: number, error: string, extra: Record<string, unknown> = {}): Result => ({
  status,
  body: { error, ...extra },
})
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface Rendered {
  to: string | null
  subject: string
  html: string
}

/** Everything up to the rendered email. A Result is a refusal. */
async function prepare(requisitionId: string, d: Deps): Promise<{ version: number; email: Rendered } | Result> {
  const { data: user } = await d.userDb.auth.getUser()
  if (!user?.user) return fail(401, 'not_signed_in')

  // The caller's own view: row-level security hides a request they cannot see.
  const { data: req, error: reqErr } = await d.userDb
    .from('requisition')
    .select('id, place_id, status, vendor_id, period_start, period_end, note, deleted_at, version')
    .eq('id', requisitionId)
    .maybeSingle()
  if (reqErr) return fail(500, 'read_failed')
  if (!req || req.deleted_at) return fail(404, 'not_found')
  const { data: allowed, error: canErr } = await d.userDb.rpc('can', {
    p_permission: 'req.approve',
    p_place_id: req.place_id,
  })
  if (canErr) return fail(500, 'permission_check_failed')
  if (allowed !== true) return fail(403, 'not_permitted')
  if (req.status !== 'approved') return fail(409, 'not_approved', { status: req.status })
  if (!req.vendor_id) return fail(422, 'no_vendor')

  const { data: vendor } = await d.adminDb
    .from('vendor')
    .select('name, email, place_id, active, deleted_at')
    .eq('id', req.vendor_id)
    .maybeSingle()
  if (!vendor || vendor.deleted_at || !vendor.active) return fail(422, 'no_vendor')

  const { data: lines, error: lineErr } = await d.adminDb
    .from('requisition_line')
    .select('qty_approved, item:item_id (name, uom:uom_code (label))')
    .eq('requisition_id', req.id)
    .is('deleted_at', null)
    .gt('qty_approved', 0)
  if (lineErr) return fail(500, 'read_failed')
  if (!lines || lines.length === 0) return fail(422, 'no_lines')

  const { data: place } = await d.adminDb
    .from('place')
    .select('name, type:type_key (label)')
    .eq('id', req.place_id)
    .maybeSingle()
  const { data: locale } = await d.adminDb.rpc('place_setting', { p_place_id: vendor.place_id, p_column: 'locale' })
  let programme = d.programmeName?.trim()
  if (!programme) {
    const { data: top } = await d.adminDb.from('place').select('name').is('parent_id', null).order('created_at').limit(1)
    programme = top?.[0]?.name ?? ''
  }

  type Joined = { qty_approved: number; item: { name: string; uom: { label: string } | null } | null }
  const rows = (lines as unknown as Joined[])
    .map((l) => ({ item: l.item?.name ?? '', qty: Number(l.qty_approved), unit: l.item?.uom?.label ?? '' }))
    .sort((a, b) => a.item.localeCompare(b.item))
  const type = (place as unknown as { type: { label: string } | null } | null)?.type
  const email = renderRequisitionEmail({
    programme,
    vendorName: vendor.name,
    placeLabel: type?.label ?? '',
    placeName: place?.name ?? '',
    periodStart: req.period_start,
    periodEnd: req.period_end,
    note: req.note,
    lines: rows,
    locale: typeof locale === 'string' ? locale : null,
  })
  return { version: req.version, email: { to: vendor.email?.trim() || null, ...email } }
}

/** body: { requisition_id, preview? }. preview returns the email without sending it. */
export async function handle(body: unknown, d: Deps): Promise<Result> {
  const b = (body ?? {}) as { requisition_id?: unknown; preview?: unknown }
  if (typeof b.requisition_id !== 'string' || !UUID.test(b.requisition_id)) return fail(400, 'bad_request')
  const prepared = await prepare(b.requisition_id, d)
  if ('status' in prepared) return prepared
  const { email, version } = prepared
  if (b.preview === true) {
    return { status: 200, body: { to: email.to, subject: email.subject, html: email.html } }
  }
  if (!email.to) return fail(422, 'no_vendor_email')

  const { data: msg, error: insErr } = await d.adminDb
    .from('outbound_message')
    .insert({ kind: 'requisition_email', to_address: email.to, subject: email.subject, ref_id: b.requisition_id, status: 'queued' })
    .select('id')
    .single()
  if (insErr || !msg) return fail(500, 'log_failed')

  const sent = await d.mailer({ from: d.from, to: email.to, subject: email.subject, html: email.html, idempotencyKey: msg.id })
  if (!sent.ok) {
    await d.adminDb.from('outbound_message').update({ status: 'failed', error: sent.error }).eq('id', msg.id)
    return fail(502, 'send_failed', { message_id: msg.id })
  }
  await d.adminDb.from('outbound_message').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', msg.id)

  // The move to `sent` is made as the caller, through sync_push.
  const { data: pushed, error: moveErr } = await d.userDb.rpc('sync_push', {
    p_mutations: [
      {
        mutation_id: crypto.randomUUID(),
        table: 'requisition',
        op: 'upsert',
        base_version: version,
        row: { id: b.requisition_id, status: 'sent' },
      },
    ],
  })
  const outcome = (pushed as { status?: string; reason?: string; detail?: string }[] | null)?.[0]
  if (moveErr || !outcome || outcome.status === 'rejected') {
    return fail(500, 'status_not_updated', { message_id: msg.id, emailed: true, reason: outcome?.reason, detail: outcome?.detail })
  }
  return { status: 200, body: { status: 'sent', message_id: msg.id, to: email.to, dry_run: d.dryRun } }
}
