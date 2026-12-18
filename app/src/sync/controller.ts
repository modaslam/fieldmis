// The sync loop (architecture section 5): decides when to run a sync. The
// work itself (push, then pull) is passed in as `run`, so this file only
// holds the scheduling: one run at a time, a run 2 seconds after a local
// write, one every 5 minutes, one when the browser comes back online, and
// back-off after a failure.

export interface SyncControllerOptions {
  /** One full sync: push, then pull. Throws on failure. */
  run: () => Promise<void>
  /** Wait after a local write before syncing. */
  writeDelayMs?: number
  /** Time between runs when nothing else triggers one. */
  intervalMs?: number
  /** First retry delay after a failure; doubles for each further failure. */
  backoffMs?: number
  backoffMaxMs?: number
  /** Called after each run finishes, with whether it worked. */
  onRun?: (ok: boolean, error?: unknown) => void
}

export interface SyncController {
  /** Run now and start the 5-minute timer (app start). */
  start(): void
  /** The browser reports a connection: run now, and forget past failures. */
  online(): void
  /** A local write happened: run after the write delay. */
  noteWrite(): void
  stop(): void
  readonly running: boolean
  /** Consecutive failed runs; 0 after a success. */
  readonly failures: number
}

export function createSyncController(opts: SyncControllerOptions): SyncController {
  const writeDelay = opts.writeDelayMs ?? 2000
  const interval = opts.intervalMs ?? 5 * 60 * 1000
  const backoffBase = opts.backoffMs ?? 5000
  const backoffMax = opts.backoffMaxMs ?? 5 * 60 * 1000

  let running = false
  let again = false
  let stopped = false
  let failures = 0
  let writeTimer: ReturnType<typeof setTimeout> | undefined
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let loopTimer: ReturnType<typeof setInterval> | undefined

  async function go(): Promise<void> {
    if (stopped) return
    if (running) {
      // A trigger during a run: go once more when it ends, so the write that
      // caused it is not left until the next 5 minutes.
      again = true
      return
    }
    running = true
    clearTimeout(writeTimer)
    clearTimeout(retryTimer)
    let ok = true
    let error: unknown
    try {
      await opts.run()
      failures = 0
    } catch (err) {
      ok = false
      error = err
      failures++
    } finally {
      running = false
    }
    opts.onRun?.(ok, error)
    if (stopped) return
    if (!ok) {
      const delay = Math.min(backoffBase * 2 ** (failures - 1), backoffMax)
      retryTimer = setTimeout(() => void go(), delay)
      again = false
    } else if (again) {
      again = false
      void go()
    }
  }

  return {
    start() {
      stopped = false
      clearInterval(loopTimer)
      loopTimer = setInterval(() => {
        // While backing off, the retry timer decides when to try again.
        if (failures === 0) void go()
      }, interval)
      void go()
    },
    online() {
      failures = 0
      void go()
    },
    noteWrite() {
      // Writes do not cut a back-off short: the retry is already queued.
      if (failures > 0 || stopped) return
      clearTimeout(writeTimer)
      writeTimer = setTimeout(() => void go(), writeDelay)
    },
    stop() {
      stopped = true
      clearTimeout(writeTimer)
      clearTimeout(retryTimer)
      clearInterval(loopTimer)
    },
    get running() {
      return running
    },
    get failures() {
      return failures
    },
  }
}
