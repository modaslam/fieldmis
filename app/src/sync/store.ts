import Dexie, { liveQuery } from 'dexie'

// The local store's interface: the only way screens, core and sync reach the
// rows kept on the device. Nothing outside this file and db.ts imports Dexie.
//
// It is the part of Dexie the app uses, written down as our own types, so a
// second implementation (the wrapper's SQLite storage, task T40, if IndexedDB
// proves unsafe there) can be added here without touching the modules. Today
// IndexedDB is the only implementation.
//
// Keys are a row's primary key: a string id for most stores, a compound
// [a, b] for a compound index, a number for the outbox's seq.

export type StoreKey = string | number | (string | number)[]

/** Rows matched by a where() or orderBy(). */
export interface StoreQuery<T> {
  toArray(): Promise<T[]>
  /** The rows sorted by one field, ascending. */
  sortBy(field: string): Promise<T[]>
  count(): Promise<number>
}

export interface StoreOrdered<T> extends StoreQuery<T> {
  reverse(): StoreQuery<T>
}

/** A lookup on an indexed field (the store's declared indexes only). */
export interface StoreWhere<T> {
  equals(value: StoreKey): StoreQuery<T>
  anyOf(values: StoreKey[]): StoreQuery<T>
  /** By default lower inclusive, upper exclusive. */
  between(lower: StoreKey, upper: StoreKey, includeLower?: boolean, includeUpper?: boolean): StoreQuery<T>
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows are plain objects whose shape each caller states
export interface StoreTable<T = any> {
  get(key: StoreKey): Promise<T | undefined>
  bulkGet(keys: StoreKey[]): Promise<(T | undefined)[]>
  toArray(): Promise<T[]>
  count(): Promise<number>
  where(index: string): StoreWhere<T>
  orderBy(index: string): StoreOrdered<T>
  /** Insert or replace. */
  put(row: T): Promise<unknown>
  bulkPut(rows: T[]): Promise<unknown>
  /** Insert; fails if the key exists. */
  add(row: T): Promise<unknown>
  /** Change some fields of one row; resolves to 1 if found, 0 if not. */
  update(key: StoreKey, changes: Partial<T>): Promise<number>
  delete(key: StoreKey): Promise<void>
  bulkDelete(keys: StoreKey[]): Promise<void>
  clear(): Promise<void>
}

export interface LocalStore {
  /** One of the stores declared in db.ts. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- see StoreTable
  table<T = any>(name: string): StoreTable<T>
  /** Runs fn with the named stores locked; any failure undoes every write in it. */
  transaction<R>(mode: 'r' | 'rw', tables: string[], fn: () => Promise<R>): Promise<R>
  open(): Promise<void>
  close(): void
  /** Removes the whole store from the device. */
  delete(): Promise<void>
}

/** A LocalStore on IndexedDB, with the Dexie database underneath (tests reach it to inject failures). */
export type IndexedDbStore = LocalStore & { readonly dexie: Dexie }

/** The IndexedDB implementation, through Dexie. */
export function indexedDbStore(dexie: Dexie): IndexedDbStore {
  return {
    dexie,
    table: <T>(name: string) => dexie.table(name) as unknown as StoreTable<T>,
    transaction: <R>(mode: 'r' | 'rw', tables: string[], fn: () => Promise<R>) =>
      dexie.transaction(mode, tables.map((t) => dexie.table(t)), fn),
    open: async () => {
      await dexie.open()
    },
    close: () => dexie.close(),
    delete: () => dexie.delete(),
  }
}

/**
 * Runs query now and again whenever a store it read changes, until the
 * returned stop function is called. The query reads through LocalStore.
 * A second implementation brings its own: it knows which stores it wrote.
 */
export function watchQuery<R>(query: () => Promise<R>, onValue: (value: R) => void, onError: (error: unknown) => void): () => void {
  const sub = liveQuery(query).subscribe({ next: onValue, error: onError })
  return () => sub.unsubscribe()
}
