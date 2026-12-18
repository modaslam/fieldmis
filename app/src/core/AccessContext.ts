import { createContext, useContext } from 'react'
import { canAt, emptyAccess, type Access, type PlaceRow, type PlaceTypeRow } from './access'

export interface AccessValue {
  access: Access
  types: PlaceTypeRow[]
  ready: boolean
  place: PlaceRow | null
  reporting: PlaceRow[]
  setPlaceId: (id: string) => void
}

export const emptyAccessValue: AccessValue = {
  access: emptyAccess, types: [], ready: false, place: null, reporting: [], setPlaceId: () => {},
}

export const AccessContext = createContext<AccessValue>(emptyAccessValue)

export function useAccess(): AccessValue {
  return useContext(AccessContext)
}

/** Whether the signed-in user holds `permission`, at `placeId` or (if omitted) anywhere. */
export function useCan(permission: string, placeId?: string | null): boolean {
  const { access } = useContext(AccessContext)
  return canAt(access, permission, placeId)
}
