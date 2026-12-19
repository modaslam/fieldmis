// The online side of sending an approved request to its vendor: the Edge
// Function send-requisition checks the caller and the status, renders the
// email, sends it and moves the request to sent (data model section 7).
export type SendResult =
  | { ok: true; to: string | null; subject: string; html: string }
  | { ok: false; error: string }
export interface InvokeError { message: string; context?: unknown }
export type Invoke = (name: string, options: { body: object }) => Promise<{ data: unknown; error: InvokeError | null }>
// The client is loaded on first use, so tests that pass their own invoke need no keys.
const defaultInvoke: Invoke = async (name, options) => {
  const { supabase } = await import('../../core/supabase')
  return supabase.functions.invoke(name, options)
}
/** The function's error code (for example not_approved), or 'network' when it could not be reached. */
async function errorCode(error: InvokeError): Promise<string> {
  const ctx = error.context
  if (ctx && typeof (ctx as Response).json === 'function') {
    try {
      const body = (await (ctx as Response).json()) as { error?: unknown }
      if (typeof body.error === 'string') return body.error
    } catch { /* not JSON */ }
    return 'failed'
  }
  return 'network'
}
async function call(id: string, preview: boolean, invoke: Invoke): Promise<SendResult> {
  let res: Awaited<ReturnType<Invoke>>
  try {
    res = await invoke('send-requisition', { body: { requisition_id: id, preview } })
  } catch {
    return { ok: false, error: 'network' }
  }
  if (res.error) return { ok: false, error: await errorCode(res.error) }
  const d = (res.data ?? {}) as { to?: string | null; subject?: string; html?: string }
  return { ok: true, to: d.to ?? null, subject: d.subject ?? '', html: d.html ?? '' }
}
/** The email as it would be sent, without sending it. */
export const previewRequisitionEmail = (id: string, invoke: Invoke = defaultInvoke) => call(id, true, invoke)
/** Sends the email to the vendor; the server then marks the request sent. */
export const sendRequisitionEmail = (id: string, invoke: Invoke = defaultInvoke) => call(id, false, invoke)
