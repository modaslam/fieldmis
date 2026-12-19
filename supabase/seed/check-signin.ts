// Signs in as each demo user of the project FIELDMIS_CONFIG names, with the
// password in .env.local, and prints what they can reach. Exits non-zero if
// any sign-in fails.
//
//   npx tsx supabase/seed/check-signin.ts
import { resolve } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { loginVars, readDemo } from '../../config/project.ts'
import { demoEmail } from './seed-demo.ts'
import { ROOT, connection, readEnvFile } from './lib.ts'

async function main(): Promise<void> {
  const { url, anonKey } = connection()
  const env = readEnvFile(resolve(ROOT, '.env.local'))
  let failed = 0
  for (const u of readDemo().users) {
    const client = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } })
    const { error } = await client.auth.signInWithPassword({ email: demoEmail(u.login), password: env[loginVars(u.persona).password] ?? '' })
    if (error) { console.log(`FAIL ${u.login}: ${error.message}`); failed++; continue }
    const { data: perms } = await client.from('my_permissions').select('permission, place_id')
    const { data: places } = await client.from('place').select('id')
    console.log(`ok   ${u.login} (${u.persona}, ${u.role}): ${perms?.length ?? 0} permissions, ${places?.length ?? 0} places visible`)
  }
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
