import { QueryClient } from '@tanstack/react-query'

// Server reads (dashboard, alerts, calendar) are cached for a short while, and
// the cache belongs to one signed-in user. Query keys hold filters, not the
// user, so when someone else signs in on the same phone the old cache must go:
// a different user (or signing out) gets a new, empty client and the previous
// one is cleared.

function newClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: 60_000, gcTime: 5 * 60_000, retry: 1, refetchOnWindowFocus: false } },
  })
}

let current: { userId: string | null; client: QueryClient } | null = null

/** The query client for this user: the same one while they stay signed in. */
export function queryClientFor(userId: string | null): QueryClient {
  if (current && current.userId === userId) return current.client
  current?.client.clear()
  current = { userId, client: newClient() }
  return current.client
}
