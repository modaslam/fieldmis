// Puts the local stack in the state the end-to-end tests need, in order:
// a fresh database, the configuration and demo data FIELDMIS_CONFIG names,
// the missing-day alerts raised now, and the Edge Functions answering.
//
//   npm run e2e:prepare     (npm run e2e:full runs this, then the tests)
//
// The database tests (npm run db:test) need the opposite: a fresh database
// with nothing loaded. npm run db:test:fresh resets and runs them; run
// e2e:prepare again afterwards before the end-to-end tests.
import { execSync } from 'node:child_process'
import { ROOT, connection, isLocalUrl } from './lib.ts'

const EDGE = 'supabase_edge_runtime_fieldmis'

function run(command: string): void {
  console.log(`\n> ${command}`)
  execSync(command, { cwd: ROOT, stdio: 'inherit' })
}

function quiet(command: string): string | null {
  try {
    return execSync(command, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

/** True when the functions gateway answers at all: any HTTP status but the
 *  gateway's own "no upstream" ones means the runtime is up. */
async function functionsAnswer(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url}/functions/v1/invite-user`, { method: 'OPTIONS' })
    return ![502, 503, 504].includes(res.status)
  } catch {
    return false
  }
}

async function main(): Promise<void> {
  // The reset empties the database: only ever the local one.
  if (process.env.SUPABASE_URL && !isLocalUrl(process.env.SUPABASE_URL)) {
    console.error(`SUPABASE_URL is ${process.env.SUPABASE_URL}: e2e:prepare is for the local stack only`)
    process.exit(1)
  }
  if (quiet('npx supabase status -o env') === null) {
    console.error('The local stack is not running. Start it first: npx supabase start')
    process.exit(1)
  }
  run('npx supabase db reset')
  run('npm run seed')
  run('npm run alerts:now')

  // The Edge Functions container is often left stopped after "supabase start"
  // or after a "supabase functions serve" terminal is closed; the users and
  // vendor email tests then fail as if the app were broken.
  const { url } = connection()
  if (quiet(`docker inspect -f "{{.State.Running}}" ${EDGE}`) !== 'true') {
    if (quiet(`docker start ${EDGE}`) === null) {
      console.error(`The Edge Functions container (${EDGE}) is missing. In a second terminal, left running: npx supabase functions serve`)
      process.exit(1)
    }
    console.log(`\nStarted ${EDGE}`)
  }
  let up = false
  for (let i = 0; i < 30 && !up; i++) {
    up = await functionsAnswer(url)
    if (!up) await new Promise((r) => setTimeout(r, 1000))
  }
  if (!up) {
    console.error('The Edge Functions do not answer. In a second terminal, left running: npx supabase functions serve')
    process.exit(1)
  }
  console.log('\nReady for: npm run e2e')
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
