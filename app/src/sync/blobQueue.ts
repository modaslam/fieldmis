import type { LocalStore } from './db'
import { unsentIds, write } from './outbox'

// Photos waiting to upload (architecture section 5, "Photos"; data model
// section 8). An invoice photo is kept on the device as a blob with its own
// queue. Once the invoice row itself has reached the server, the blob goes to
// Storage under `<place_id>/<invoice_id>.<ext>`, then the invoice row is
// updated with that path through the usual outbox.

export const INVOICE_BUCKET = 'invoices'

export interface BlobQueueRow {
  /** The invoice the photo belongs to; one photo per invoice. */
  invoice_id: string
  place_id: string
  /** File extension without the dot, from the image type. */
  ext: string
  type: string
  blob: Blob
}

export interface BlobServer {
  /** Stores `blob` at `path` in the invoices bucket, replacing any earlier file. */
  uploadBlob(path: string, blob: Blob, contentType: string): Promise<void>
}

/** The Storage path of an invoice's photo. */
export function imagePath(placeId: string, invoiceId: string, ext: string): string {
  return `${placeId}/${invoiceId}.${ext}`
}

/** File extension for an image type; jpeg when unknown. */
export function extensionFor(type: string): string {
  const sub = type.toLowerCase().split('/')[1] ?? ''
  if (sub === 'png' || sub === 'webp' || sub === 'gif') return sub
  return 'jpg'
}

export async function queueBlob(db: LocalStore, row: BlobQueueRow): Promise<void> {
  await db.table('blob_queue').put(row)
}

export async function queuedBlobs(db: LocalStore): Promise<BlobQueueRow[]> {
  return (await db.table('blob_queue').toArray()) as BlobQueueRow[]
}

/**
 * Uploads each queued photo whose invoice the server has acknowledged, then
 * sets the invoice's image_path and takes the photo off the queue. A failed
 * upload stays queued for the next sync. Returns how many were uploaded.
 */
export async function uploadBlobs(db: LocalStore, server: BlobServer): Promise<number> {
  const queued = await queuedBlobs(db)
  if (queued.length === 0) return 0
  const unsent = (await unsentIds(db)).get('invoice') ?? new Set<string>()
  let uploaded = 0
  for (const q of queued) {
    if (unsent.has(q.invoice_id)) continue // the invoice has not reached the server yet
    const invoice = await db.table('invoice').get(q.invoice_id)
    if (!invoice) {
      await db.table('blob_queue').delete(q.invoice_id) // the invoice is gone from this device
      continue
    }
    const path = imagePath(q.place_id, q.invoice_id, q.ext)
    try {
      await server.uploadBlob(path, q.blob, q.type)
    } catch (e) {
      console.warn('blob upload', e)
      continue
    }
    await write(db, 'invoice', { id: q.invoice_id, image_path: path })
    await db.table('blob_queue').delete(q.invoice_id)
    uploaded++
  }
  return uploaded
}
