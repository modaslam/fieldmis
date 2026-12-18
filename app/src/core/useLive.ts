import { liveQuery } from 'dexie'
import { useEffect, useState } from 'react'

/** The result of a local-store query, kept current as the store changes. */
export function useLive<T>(query: (() => Promise<T>) | null, deps: unknown[]): T | undefined {
  const [value, setValue] = useState<T | undefined>(undefined)
  useEffect(() => {
    if (!query) return
    const sub = liveQuery(query).subscribe({ next: setValue, error: (e) => console.warn('daily', e) })
    return () => sub.unsubscribe()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return value
}
