import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// T37 security pass: the service-role key never reaches the app. Checks the
// source, and the built bundle when `npm run build` has been run.
const root = resolve(__dirname, '..', '..')

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? files(p) : [p]
  })
}

// A Supabase key is a JWT; its middle part says which role it is for.
function serviceRoleJwts(text: string): string[] {
  return (text.match(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g) ?? []).filter((jwt) => {
    try {
      return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).role === 'service_role'
    } catch {
      return false
    }
  })
}

const NAMES = /service[_-]?role|SERVICE_ROLE/i

describe('no service-role key in the app', () => {
  it('is not named or used in the source', () => {
    const offenders = files(join(root, 'src'))
      .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f))
      .filter((f) => {
        // Comments that say "never use it" are allowed; code that reads it is not.
        const code = readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n')
        return NAMES.test(code) || serviceRoleJwts(code).length > 0
      })
    expect(offenders).toEqual([])
  })

  it('is not in an environment file for the build', () => {
    const offenders = readdirSync(root)
      .filter((f) => f.startsWith('.env'))
      .filter((f) => NAMES.test(readFileSync(join(root, f), 'utf8')) || serviceRoleJwts(readFileSync(join(root, f), 'utf8')).length > 0)
    expect(offenders).toEqual([])
  })

  it('is not in the built bundle', () => {
    const dist = join(root, 'dist')
    if (!existsSync(dist)) return // run `npm run build` first to cover the bundle
    const offenders = files(dist)
      .filter((f) => /\.(js|html|map|json|webmanifest)$/.test(f))
      .filter((f) => serviceRoleJwts(readFileSync(f, 'utf8')).length > 0)
    expect(offenders).toEqual([])
  })
})
