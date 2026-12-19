import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { AccessContext, useCan } from './AccessContext'
import { canAt, toAuthEmail, visibleNav, type Access } from './access'

// Fixture: a small tree. country > region R1 > (K1, S1 > C1), region R2 > (K2, S2).
// K1 supplies S1. (Words like "kitchen" appear only in tests, as fixtures.)
const places = [
  { id: 'country', type_key: 'country', parent_id: null, name: 'Land' },
  { id: 'R1', type_key: 'region', parent_id: 'country', name: 'North' },
  { id: 'R2', type_key: 'region', parent_id: 'country', name: 'South' },
  { id: 'K1', type_key: 'kitchen', parent_id: 'R1', name: 'K1' },
  { id: 'K2', type_key: 'kitchen', parent_id: 'R2', name: 'K2' },
  { id: 'S1', type_key: 'school', parent_id: 'R1', name: 'S1' },
  { id: 'S2', type_key: 'school', parent_id: 'R2', name: 'S2' },
  { id: 'C1', type_key: 'class', parent_id: 'S1', name: 'C1' },
  { id: 'C2', type_key: 'class', parent_id: 'S2', name: 'C2' },
]
const links = [{ from_place_id: 'K1', to_place_id: 'S1' }, { from_place_id: 'K2', to_place_id: 'S2' }]
const withGrants = (grants: Access['grants']): Access => ({ grants, places, links })

function show(access: Access, permission: string, placeId?: string) {
  function Probe() {
    return <>{String(useCan(permission, placeId))}</>
  }
  const value = { access, types: [], ready: true, place: null, reporting: [], setPlaceId: () => {} }
  return renderToString(
    <AccessContext.Provider value={value}><Probe /></AccessContext.Provider>,
  )
}

describe('useCan', () => {
  const chef = withGrants([{ permission: 'daily.enter', place_id: 'K1' }])

  it('is true at the assigned place and beneath it', () => {
    expect(show(chef, 'daily.enter', 'K1')).toBe('true')
  })
  it('reaches a place the assigned place supplies, and its classes', () => {
    expect(show(chef, 'daily.enter', 'S1')).toBe('true')
    expect(show(chef, 'daily.enter', 'C1')).toBe('true')
  })
  it('does not reach another place or its supplied schools', () => {
    expect(show(chef, 'daily.enter', 'K2')).toBe('false')
    expect(show(chef, 'daily.enter', 'S2')).toBe('false')
  })
  it('is false for a permission not held', () => {
    expect(show(chef, 'admin.users')).toBe('false')
  })
  it('without a place means anywhere', () => {
    expect(show(chef, 'daily.enter')).toBe('true')
  })
  it('a region grant reaches everything beneath and nothing in another region', () => {
    const mgr = withGrants([{ permission: 'watch.view', place_id: 'R1' }])
    expect(canAt(mgr, 'watch.view', 'C1')).toBe(true)
    expect(canAt(mgr, 'watch.view', 'K2')).toBe(false)
  })
  it('no grants, no access', () => {
    expect(show(withGrants([]), 'daily.view')).toBe('false')
  })
})

describe('navigation by role', () => {
  // Both example configurations: the menu follows permissions, never role names.
  const navFor = (file: string) => {
    const config = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../config', file), 'utf8'))
    return (roleKey: string) => {
      const role = config.roles.find((r: { key: string }) => r.key === roleKey)
      return visibleNav(withGrants(role.permissions.map((permission: string) => ({ permission, place_id: 'R1' })))).map((i) => i.key)
    }
  }
  it('feeding programme: each role sees only its own items', () => {
    const nav = navFor('feeding.example.json')
    expect(nav('head_chef')).toEqual(['daily', 'calendar', 'stock', 'procurement'])
    expect(nav('teacher')).toEqual(['daily', 'calendar', 'myplace'])
    expect(nav('programme_manager')).toEqual(['daily', 'calendar', 'stock', 'watch', 'alerts'])
    expect(nav('admin')).toEqual(['daily', 'calendar', 'stock', 'procurement', 'watch', 'alerts', 'admin'])
  })
  it('clinic programme: each role sees only its own items', () => {
    const nav = navFor('clinic.example.json')
    expect(nav('nurse')).toEqual(['daily', 'calendar', 'stock', 'procurement'])
    expect(nav('district_officer')).toEqual(['daily', 'calendar', 'stock', 'watch', 'alerts'])
    expect(nav('admin')).toEqual(['daily', 'calendar', 'stock', 'procurement', 'watch', 'alerts', 'admin'])
  })
})

describe('sign-in name', () => {
  it('turns a login name into the made-up address, keeps an email', () => {
    expect(toAuthEmail(' chef ')).toBe('chef@users.invalid')
    expect(toAuthEmail('a@b.org')).toBe('a@b.org')
  })
})
