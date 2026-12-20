import { useEffect, useState } from 'react'
import { watchQuery } from '../sync/store'

/** The result of a local-store query, kept current as the store changes. */
export function useLive<T>(query: (() => Promise<T>) | null, deps: unknown[]): T | undefined {
  const [value, setValue] = useState<T | undefined>(undefined)
  useEffect(() => {
    if (!query) return
    return watchQuery(query, setValue, (e) => console.warn('daily', e))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return value
}
