// One command builds one client's Android app (task T39):
//
//   npm run android -- [client] [--install]
//
// client is a configuration name or path, as FIELDMIS_CONFIG takes it
// (config/project.ts); unset, FIELDMIS_CONFIG or feeding. The configuration's
// "app" block gives the application id, name, icon, launch screen and server
// address. --install puts the debug build on the connected phone or emulator
// and, for a local server, opens the adb tunnel the app needs to reach it.
//
// Steps: build the web app for the wrapper (no service worker, the client's
// server baked in), write the client's Android settings into android/client
// (not committed; android/app/build.gradle reads it), copy the build into the
// Android project, and run Gradle for an unsigned debug APK. Release signing
// and store builds are task T40.
//
// Needs JAVA_HOME (Android Studio's jbr folder will do) and the Android SDK:
// ANDROID_HOME, or sdk.dir in android/local.properties.
import { execFileSync, execSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp, { type Sharp } from 'sharp'
import { resolveProject } from '../../config/project'

interface AppConfig {
  id: string
  name?: string
  server_url: string
  icon?: string
  splash?: string
  splash_background?: string
}

const APP = fileURLToPath(new URL('..', import.meta.url))
const ANDROID = join(APP, 'android')
const MAIN_RES = join(ANDROID, 'app', 'src', 'main', 'res')
const CLIENT = join(ANDROID, 'client')
const win = process.platform === 'win32'

const args = process.argv.slice(2)
const install = args.includes('--install')
const named = args.find((a) => !a.startsWith('--'))
if (named) process.env.FIELDMIS_CONFIG = named

const project = resolveProject()
const config = JSON.parse(readFileSync(project.configPath, 'utf8')) as { name: string; app?: AppConfig }
if (!config.app) fail(`${project.configPath} has no "app" block: add id and server_url (config/config.schema.json)`)
const app = config.app
const fromConfig = (p: string) => resolve(dirname(project.configPath), p)
const icon = app.icon ? fromConfig(app.icon) : join(APP, 'public', 'icons', 'icon-512.png')
const splash = app.splash ? fromConfig(app.splash) : icon
const splashBackground = app.splash_background ?? '#ffffff'
const appName = app.name ?? config.name
const server = new URL(app.server_url)
const version = JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8')).version as string

console.log(`${project.name}: ${app.id} "${appName}" version ${version}, server ${app.server_url}`)

// ------------------------------------------------------------ web build
const env: NodeJS.ProcessEnv = {
  ...process.env,
  FIELDMIS_CONFIG: project.configPath,
  FIELDMIS_NATIVE: '1',
  VITE_SUPABASE_URL: app.server_url,
  VITE_SUPABASE_ANON_KEY: anonKey(),
}
delete env.VITE_E2E
run('npm', ['run', 'build'], APP, env)

// ------------------------------------------------------------ Capacitor config
// http is for a local stack only. The address must not be "localhost": the
// wrapper serves the app itself at https://localhost and would take the
// requests for its own; use 127.0.0.1 (adb reverse tcp:54321 tcp:54321).
if (server.protocol === 'http:' && server.hostname === 'localhost') fail('server_url: use 127.0.0.1, not localhost, for a local stack')
writeFileSync(join(APP, 'capacitor.config.json'), JSON.stringify({
  appId: app.id,
  appName,
  webDir: 'dist',
  android: { allowMixedContent: false },
}, null, 2) + '\n')

// ------------------------------------------------------------ android/client
rmSync(CLIENT, { recursive: true, force: true })
mkdirSync(join(CLIENT, 'res', 'values'), { recursive: true })
mkdirSync(join(CLIENT, 'res', 'xml'), { recursive: true })
writeFileSync(join(CLIENT, 'client.properties'), [
  `# Written by app/scripts/build-android.ts for ${project.name}. Do not edit; do not commit.`,
  `applicationId=${app.id}`,
  `versionName=${version}`,
  `versionCode=${versionCode(version)}`,
  '',
].join('\n'))
writeFileSync(join(CLIENT, 'res', 'values', 'strings.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">${xml(appName)}</string>
    <string name="title_activity_main">${xml(appName)}</string>
</resources>
`)
// Cleartext only to a local stack's own address; https everywhere else.
writeFileSync(join(CLIENT, 'res', 'xml', 'network_security_config.xml'), `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />${server.protocol === 'http:' ? `
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">${xml(server.hostname)}</domain>
    </domain-config>` : ''}
</network-security-config>
`)
await drawImages()

// ------------------------------------------------------------ sync and Gradle
run('npx', ['cap', 'sync', 'android'], APP, env)
const gradle = join(ANDROID, win ? 'gradlew.bat' : 'gradlew')
// No daemon: a daemon started here outlives the build and keeps this command's
// output open, so a caller reading the output (a pipe, a CI step, an agent)
// would wait for it long after the APK is written.
run(gradle, ['assembleDebug', '--console=plain', '--no-daemon'], ANDROID, env)
const apk = join(ANDROID, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk')
console.log(`\nDebug build: ${relative(process.cwd(), apk)}`)
if (install) run(adb(), ['install', '-r', apk], ANDROID, env)
// A local stack is on this computer, not on the phone: the phone's own
// 127.0.0.1 is carried here through adb. See docs/new-project.md, section 9,
// for how to take it away again when testing offline.
if (server.protocol === 'http:') {
  const port = server.port || '80'
  if (install) run(adb(), ['reverse', `tcp:${port}`, `tcp:${port}`], ANDROID, env)
  else console.log(`Local server: after installing, run "adb reverse tcp:${port} tcp:${port}" so the app reaches it.`)
}

// ------------------------------------------------------------ helpers

/** Every launcher icon and launch screen image in the template, redrawn at
 *  the same size and qualifier from the client's images. Build-type resources
 *  win over main, so each one the template has must be covered. */
async function drawImages(): Promise<void> {
  const bg = hex(splashBackground)
  for (const dir of readdirSync(MAIN_RES)) {
    for (const file of readdirSync(join(MAIN_RES, dir))) {
      if (!file.endsWith('.png')) continue
      const out = join(CLIENT, 'res', dir, file)
      const { width = 0, height = 0 } = await sharp(join(MAIN_RES, dir, file)).metadata()
      const fitted = (size: number) => sharp(icon).resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()
      let image: Sharp | null = null
      if (file === 'ic_launcher.png') {
        image = sharp(await fitted(width))
      } else if (file === 'ic_launcher_round.png') {
        const mask = Buffer.from(`<svg width="${width}" height="${height}"><circle cx="${width / 2}" cy="${height / 2}" r="${width / 2}"/></svg>`)
        image = sharp(await fitted(width)).composite([{ input: mask, blend: 'dest-in' }])
      } else if (file === 'ic_launcher_foreground.png') {
        // Adaptive icon: the launcher shows the middle 66 of 108 units at most.
        const size = Math.round(width * 66 / 108)
        image = sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
          .composite([{ input: await fitted(size), gravity: 'centre' }])
      } else if (file === 'splash.png') {
        const size = Math.round(Math.min(width, height) * 0.35)
        const mark = await sharp(splash).resize(size, size, { fit: 'contain', background: { ...bg, alpha: 0 } }).png().toBuffer()
        image = sharp({ create: { width, height, channels: 4, background: { ...bg, alpha: 1 } } })
          .composite([{ input: mark, gravity: 'centre' }])
      }
      if (!image) continue
      mkdirSync(dirname(out), { recursive: true })
      await image.png().toFile(out)
    }
  }
}

/** The anon key: VITE_SUPABASE_ANON_KEY, or the local stack's own for a local server. */
function anonKey(): string {
  if (process.env.VITE_SUPABASE_ANON_KEY) return process.env.VITE_SUPABASE_ANON_KEY
  const local = ['127.0.0.1', 'localhost', '10.0.2.2'].includes(new URL(config.app!.server_url).hostname)
  if (!local) fail('Set VITE_SUPABASE_ANON_KEY to the client project\'s anon key')
  const out = execSync('npx supabase status -o env', { cwd: resolve(APP, '..'), encoding: 'utf8' })
  const key = /^ANON_KEY="?([^"\r\n]+)"?/m.exec(out)?.[1]
  if (!key) fail('No anon key from "supabase status": is the local stack running?')
  return key
}

/** 1.2.3 becomes 10203: the store needs a whole number that only goes up. */
function versionCode(v: string): number {
  const [major = 0, minor = 0, patch = 0] = v.split('.').map((p) => parseInt(p, 10) || 0)
  return major * 10000 + minor * 100 + patch
}

function adb(): string {
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? sdkFromLocalProperties()
  const exe = sdk ? join(sdk, 'platform-tools', win ? 'adb.exe' : 'adb') : 'adb'
  return existsSync(exe) ? exe : 'adb'
}

function sdkFromLocalProperties(): string | undefined {
  const p = join(ANDROID, 'local.properties')
  if (!existsSync(p)) return undefined
  return /^sdk\.dir=(.*)$/m.exec(readFileSync(p, 'utf8'))?.[1]?.replace(/\\:/g, ':').replace(/\\\\/g, '\\').trim()
}

function run(cmd: string, argv: string[], cwd: string, runEnv: NodeJS.ProcessEnv): void {
  console.log(`\n> ${cmd} ${argv.join(' ')}`)
  if (!win) return void execFileSync(cmd, argv, { cwd, env: runEnv, stdio: 'inherit' })
  // npx, npm and gradlew are .cmd and .bat files on Windows, which need cmd.
  const quoted = [cmd, ...argv].map((a) => (/[\s"]/.test(a) ? `"${a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"` : a)).join(' ')
  execSync(quoted, { cwd, env: runEnv, stdio: 'inherit' })
}

function hex(c: string): { r: number; g: number; b: number } {
  return { r: parseInt(c.slice(1, 3), 16), g: parseInt(c.slice(3, 5), 16), b: parseInt(c.slice(5, 7), 16) }
}

function xml(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, "\\'").replace(/"/g, '\\"')
}

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}
