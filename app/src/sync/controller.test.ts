import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSyncController } from './controller'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000)

describe('sync controller scheduling', () => {
  it('runs on start and then every 5 minutes', async () => {
    const run = vi.fn().mockResolvedValue(undefined)
    const c = createSyncController({ run })
    c.start()
    await seconds(0)
    expect(run).toHaveBeenCalledTimes(1)
    await seconds(299)
    expect(run).toHaveBeenCalledTimes(1)
    await seconds(1)
    expect(run).toHaveBeenCalledTimes(2)
    await seconds(300)
    expect(run).toHaveBeenCalledTimes(3)
    c.stop()
  })

  it('runs 2 seconds after a write, and several writes make one run', async () => {
    const run = vi.fn().mockResolvedValue(undefined)
    const c = createSyncController({ run })
    c.noteWrite()
    await seconds(1)
    c.noteWrite()
    await seconds(1.9)
    expect(run).not.toHaveBeenCalled()
    await seconds(0.2)
    expect(run).toHaveBeenCalledTimes(1)
    c.stop()
  })

  it('runs at once when the browser comes online', async () => {
    const run = vi.fn().mockResolvedValue(undefined)
    const c = createSyncController({ run })
    c.online()
    await seconds(0)
    expect(run).toHaveBeenCalledTimes(1)
    c.stop()
  })

  it('never runs two at once, and runs again after a trigger during a run', async () => {
    let release!: () => void
    let active = 0
    let most = 0
    const run = vi.fn(async () => {
      active++
      most = Math.max(most, active)
      await new Promise<void>((r) => (release = r))
      active--
    })
    const c = createSyncController({ run })
    c.online()
    await seconds(0)
    c.online()
    c.online()
    await seconds(0)
    expect(run).toHaveBeenCalledTimes(1)
    expect(c.running).toBe(true)
    release()
    await seconds(0)
    expect(run).toHaveBeenCalledTimes(2)
    release()
    await seconds(0)
    expect(run).toHaveBeenCalledTimes(2)
    expect(most).toBe(1)
    c.stop()
  })
})

describe('sync controller back-off', () => {
  it('retries after 5s, 10s, 20s ... up to 5 minutes', async () => {
    const run = vi.fn().mockRejectedValue(new Error('offline'))
    const c = createSyncController({ run })
    c.online()
    await seconds(0)
    expect(run).toHaveBeenCalledTimes(1)
    // Runs happen at 0, 5, 15, 35, 75, 155, 315 s, then every 300 s (the cap).
    const at = [5, 15, 35, 75, 155, 315, 615]
    let now = 0
    for (let i = 0; i < at.length; i++) {
      await seconds(at[i] - now - 0.1)
      expect(run).toHaveBeenCalledTimes(i + 1)
      await seconds(0.2)
      now = at[i] + 0.1
      expect(run).toHaveBeenCalledTimes(i + 2)
    }
    expect(c.failures).toBe(8)
    c.stop()
  })

  it('ignores writes and the 5-minute timer while backing off', async () => {
    const run = vi.fn().mockRejectedValue(new Error('offline'))
    const c = createSyncController({ run })
    c.online()
    await seconds(0)
    c.noteWrite()
    await seconds(3)
    expect(run).toHaveBeenCalledTimes(1)
    c.stop()
  })

  it('back to normal after a success; online resets the back-off', async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(undefined)
    const onRun = vi.fn()
    const c = createSyncController({ run, onRun })
    c.online()
    await seconds(0)
    expect(c.failures).toBe(1)
    c.online() // connection came back: no waiting for the retry timer
    await seconds(0)
    expect(run).toHaveBeenCalledTimes(2)
    expect(c.failures).toBe(0)
    expect(onRun).toHaveBeenLastCalledWith(true, undefined)
    await seconds(300)
    expect(run).toHaveBeenCalledTimes(2) // no start(), so no 5-minute timer and no stray retry
    c.stop()
  })

  it('does nothing after stop', async () => {
    const run = vi.fn().mockResolvedValue(undefined)
    const c = createSyncController({ run })
    c.start()
    await seconds(0)
    c.stop()
    c.noteWrite()
    c.online()
    await seconds(600)
    expect(run).toHaveBeenCalledTimes(1)
  })
})
