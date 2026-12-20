import { Capacitor } from '@capacitor/core'

/** True inside the store app (the Capacitor wrapper), false in a browser.
 *  The wrapper loads the bundled build, so the service worker, the browser
 *  install prompts and the iPhone home-screen reminder are off there. */
export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform()
}
