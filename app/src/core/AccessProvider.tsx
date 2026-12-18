import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import { useAuth } from './auth'
import { reportingPlaces, type Access, type PlaceTypeRow } from './access'
import { AccessContext, emptyAccessValue, type AccessValue } from './AccessContext'
import { readLocalAccess } from './localAccess'
import { localStoreFor } from '../sync/localStore'

export function AccessProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const userId = session?.user.id
  const [loaded, setLoaded] = useState<{ userId: string; access: Access; types: PlaceTypeRow[] } | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    void (async () => {
      // What the last sync left on the device first, so the user's places are
      // known with no connection; then the server's, when it answers.
      let local: Awaited<ReturnType<typeof readLocalAccess>> = null
      try {
        local = await readLocalAccess(localStoreFor(userId))
      } catch (e) {
        console.warn('local access', e)
      }
      if (cancelled) return
      if (local) setLoaded({ userId, ...local })

      const [perms, places, types, links] = await Promise.all([
        supabase.from('my_permissions').select('permission, place_id'),
        supabase.from('place').select('id, type_key, parent_id, name').is('deleted_at', null),
        supabase.from('place_type').select('key, label, reports_daily, sort'),
        supabase.from('place_link').select('from_place_id, to_place_id').eq('kind', 'supplies').is('deleted_at', null),
      ])
      if (cancelled) return
      if (perms.error || places.error || types.error || links.error) {
        // Offline or failing: keep the local copy; with none, show no places.
        if (!local) setLoaded({ userId, access: { grants: [], places: [], links: [] }, types: [] })
        return
      }
      setLoaded({
        userId,
        access: {
          grants: perms.data ?? [],
          places: places.data ?? [],
          links: links.data ?? [],
        },
        types: (types.data ?? []).sort((a, b) => a.sort - b.sort),
      })
    })()
    return () => { cancelled = true }
  }, [userId])

  const value = useMemo<AccessValue>(() => {
    if (!loaded || loaded.userId !== userId) return emptyAccessValue
    const reporting = reportingPlaces(loaded.access, loaded.types)
    const place = reporting.find((p) => p.id === chosen) ?? reporting[0] ?? null
    return { access: loaded.access, types: loaded.types, ready: true, place, reporting, setPlaceId: setChosen }
  }, [loaded, userId, chosen])

  return <AccessContext.Provider value={value}>{children}</AccessContext.Provider>
}
