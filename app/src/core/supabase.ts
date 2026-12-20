import { createClient, type SupportedStorage } from '@supabase/supabase-js'
import { Preferences } from '@capacitor/preferences'
import { isNativeApp } from './native'

const url = import.meta.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321'
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY ?? ''

/** In the store app the session is kept in the app's own preferences (Android
 *  SharedPreferences), which outlive app restarts and are not part of the web
 *  view's storage. */
export const nativeSessionStorage: SupportedStorage = {
  getItem: async (key) => (await Preferences.get({ key })).value,
  setItem: async (key, value) => { await Preferences.set({ key, value }) },
  removeItem: async (key) => { await Preferences.remove({ key }) },
}

// The anon key only. The service-role key never belongs in the app.
// supabase-js keeps the session (localStorage in a browser, the preferences
// above in the store app) and refreshes it, so the user stays signed in
// across restarts.
export const supabase = createClient(url, anonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    ...(isNativeApp() ? { storage: nativeSessionStorage } : {}),
  },
})
