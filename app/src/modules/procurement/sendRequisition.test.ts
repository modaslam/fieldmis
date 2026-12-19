import { describe, expect, it, vi } from 'vitest'
import { previewRequisitionEmail, sendRequisitionEmail, type Invoke } from './sendRequisition'
describe('calling send-requisition', () => {
  it('asks for a preview or a send of one request', async () => {
    const invoke = vi.fn<Invoke>().mockResolvedValue({ data: { to: 'v@x.test', subject: 'S', html: '<p>x</p>' }, error: null })
    expect(await previewRequisitionEmail('r1', invoke)).toEqual({ ok: true, to: 'v@x.test', subject: 'S', html: '<p>x</p>' })
    await sendRequisitionEmail('r1', invoke)
    expect(invoke).toHaveBeenNthCalledWith(1, 'send-requisition', { body: { requisition_id: 'r1', preview: true } })
    expect(invoke).toHaveBeenNthCalledWith(2, 'send-requisition', { body: { requisition_id: 'r1', preview: false } })
  })
  it('reads the error code the function answered with', async () => {
    const context = new Response(JSON.stringify({ error: 'not_approved' }), { status: 409 })
    const invoke: Invoke = () => Promise.resolve({ data: null, error: { message: 'x', context } })
    expect(await sendRequisitionEmail('r1', invoke)).toEqual({ ok: false, error: 'not_approved' })
  })
  it('reports a connection problem as network', async () => {
    const down: Invoke = () => Promise.reject(new TypeError('Failed to fetch'))
    expect(await sendRequisitionEmail('r1', down)).toEqual({ ok: false, error: 'network' })
    const noContext: Invoke = () => Promise.resolve({ data: null, error: { message: 'Relay Error' } })
    expect(await sendRequisitionEmail('r1', noContext)).toEqual({ ok: false, error: 'network' })
  })
})
