import type { LocalStore } from './db'

// Key tables: small lookup tables with a text key and no sync columns
// (data model sections 3, 4 and 7), so sync_pull does not carry them. Each
// sync copies them whole into the local store, so field screens read them
// from the store like everything else.

/** The key tables the device keeps, with each one's key column. */
export const KEY_TABLES = { place_type: 'key', metric: 'key', uom: 'code', app_setting: 'key' } as const
export type KeyTable = keyof typeof KEY_TABLES

export interface KeyTableServer {
  keyTable(table: KeyTable): Promise<Record<string, unknown>[]>
}

/** Replaces each key table in the store with the server's rows. A table the
 *  server fails to give is left as it was. */
export async function pullKeyTables(db: LocalStore, server: KeyTableServer): Promise<void> {
  for (const table of Object.keys(KEY_TABLES) as KeyTable[]) {
    const rows = await server.keyTable(table)
    await db.transaction('rw', db.table(table), async () => {
      await db.table(table).clear()
      await db.table(table).bulkPut(rows)
    })
  }
}

/** A value from the local copy of app_setting, or undefined. */
export async function localSetting(db: LocalStore, key: string): Promise<unknown> {
  const row = (await db.table('app_setting').get(key)) as { value: unknown } | undefined
  return row?.value
}
