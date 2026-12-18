import type { LocalStore } from './db'
import { unsentIds } from './outbox'
import { pull, type PullServer } from './pull'
import { push, type PushServer } from './push'
import { reconcile, type ReconcileServer } from './reconcile'

/** One full sync: send the outbox, pull changes, then drop rows the user can
 *  no longer reach. Rows with an unsent write are kept. */
export async function runSync(db: LocalStore, server: PushServer & PullServer & ReconcileServer): Promise<void> {
  await push(db, server)
  await pull(db, server)
  const unsent = await unsentIds(db)
  await reconcile(db, server, { keep: (table) => unsent.get(table) ?? new Set<string>() })
}
