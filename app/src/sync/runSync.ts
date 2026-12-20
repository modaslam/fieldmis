import { uploadBlobs, type BlobServer } from './blobQueue'
import type { LocalStore } from './db'
import { unsentIds } from './outbox'
import { pullKeyTables, type KeyTableServer } from './keyTables'
import { pull, type PullServer } from './pull'
import { checkVersion, push, type PushServer } from './push'
import { reconcile, type ReconcileServer } from './reconcile'

/** One full sync: send the outbox, upload queued photos, pull changes and the
 *  key tables, ask for the version check if nothing was sent, then drop rows
 *  the user can no longer reach. Rows with an unsent write are kept. */
export async function runSync(
  db: LocalStore,
  server: PushServer & PullServer & ReconcileServer & KeyTableServer & BlobServer,
): Promise<void> {
  const pushed = await push(db, server)
  await uploadBlobs(db, server)
  await pull(db, server)
  await pullKeyTables(db, server)
  if (!pushed.checked) await checkVersion(db, server)
  const unsent = await unsentIds(db)
  await reconcile(db, server, { keep: (table) => unsent.get(table) ?? new Set<string>() })
}
