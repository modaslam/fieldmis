export interface DeviceInfo {
  userAgent: string
  maxTouchPoints: number
  standalone: boolean
}

/** True on an iPhone or iPad browser tab that has not been added to the home
 *  screen. Safari may clear the storage of such a tab, so the app asks first. */
export function needsInstallExplainer(d: DeviceInfo): boolean {
  const ios = /iPhone|iPad|iPod/.test(d.userAgent)
  // iPadOS reports a Mac user agent; a touch screen gives it away.
  const ipadAsMac = /Macintosh/.test(d.userAgent) && d.maxTouchPoints > 1
  return (ios || ipadAsMac) && !d.standalone
}

export function currentDevice(): DeviceInfo {
  const nav = navigator as Navigator & { standalone?: boolean }
  return {
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints,
    standalone: nav.standalone === true || window.matchMedia('(display-mode: standalone)').matches,
  }
}

/** Ask the browser not to clear this app's storage. Safe to call repeatedly. */
export async function requestPersistentStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false
  try {
    return (await navigator.storage.persisted()) || (await navigator.storage.persist())
  } catch {
    return false
  }
}
