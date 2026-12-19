import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { extensionFor, imagePath, queueBlob, queuedBlobs, uploadBlobs, type BlobServer } from './blobQueue'
import { openLocalStore, type LocalStore, type OutboxRecord } from './db'
import { write } from './outbox'

const blob = new Blob(['photo'], { type: 'image/jpeg' })
const entry = { invoice_id: 'inv-1', place_id: 'k-1', ext: 'jpg', type: 'image/jpeg', blob }

describe('blob queue', () => {
  let db: LocalStore
  let uploads: { path: string; type: string }[]
  let fail: boolean
  const server: BlobServer = {
    async uploadBlob(path, _blob, type) {
      if (fail) throw new Error('offline')
      uploads.push({ path, type })
    },
  }
  beforeEach(() => {
    db = openLocalStore(`blob-${Math.random()}`)
    uploads = []
    fail = false
  })
  afterEach(async () => { await db.delete() })

  const outbox = async () => (await db.table('outbox').toArray()) as OutboxRecord[]
  const acknowledged = async () => { await db.table('outbox').clear() } // push removed the invoice's records

  it('names the file after the kitchen and the invoice', () => {
    expect(imagePath('k-1', 'inv-1', 'jpg')).toBe('k-1/inv-1.jpg')
    expect(extensionFor('image/png')).toBe('png')
    expect(extensionFor('image/jpeg')).toBe('jpg')
    expect(extensionFor('application/octet-stream')).toBe('jpg')
  })

  it('waits while the invoice itself has not reached the server', async () => {
    await write(db, 'invoice', { id: 'inv-1', place_id: 'k-1' })
    await queueBlob(db, entry)
    expect(await uploadBlobs(db, server)).toBe(0)
    expect(uploads).toEqual([])
    expect(await queuedBlobs(db)).toHaveLength(1)
  })

  it('uploads once the invoice is acknowledged, then sets image_path and clears the queue', async () => {
    await write(db, 'invoice', { id: 'inv-1', place_id: 'k-1' })
    await acknowledged()
    await queueBlob(db, entry)
    expect(await uploadBlobs(db, server)).toBe(1)
    expect(uploads).toEqual([{ path: 'k-1/inv-1.jpg', type: 'image/jpeg' }])
    expect(await queuedBlobs(db)).toEqual([])
    const out = await outbox()
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ table: 'invoice', op: 'upsert', row: { id: 'inv-1', image_path: 'k-1/inv-1.jpg' } })
  })

  it('keeps the photo queued when the upload fails, and tries again next time', async () => {
    await write(db, 'invoice', { id: 'inv-1', place_id: 'k-1' })
    await acknowledged()
    await queueBlob(db, entry)
    fail = true
    expect(await uploadBlobs(db, server)).toBe(0)
    expect(await queuedBlobs(db)).toHaveLength(1)
    expect(await outbox()).toEqual([])
    fail = false
    expect(await uploadBlobs(db, server)).toBe(1)
  })

  it('drops a photo whose invoice is no longer on the device', async () => {
    await queueBlob(db, entry)
    expect(await uploadBlobs(db, server)).toBe(0)
    expect(await queuedBlobs(db)).toEqual([])
  })
})
