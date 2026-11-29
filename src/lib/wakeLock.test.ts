/** F9 look and feel: the screen stays on while measuring and on the camera, where supported. */
import { describe, expect, it, vi } from 'vitest'
import { holdScreenOn } from './wakeLock'

function fakeEnv(opts: { supported?: boolean; refuse?: boolean; visible?: boolean } = {}) {
  const listeners = new Set<() => void>()
  const release = vi.fn(async () => {})
  const request = vi.fn(async () => {
    if (opts.refuse) throw new Error('NotAllowedError')
    return { release }
  })
  const doc = {
    visibilityState: opts.visible === false ? 'hidden' : 'visible',
    addEventListener: (_t: 'visibilitychange', f: () => void) => listeners.add(f),
    removeEventListener: (_t: 'visibilitychange', f: () => void) => listeners.delete(f),
  }
  const env = { wakeLock: opts.supported === false ? undefined : { request }, doc }
  const flip = (state: 'visible' | 'hidden') => {
    doc.visibilityState = state
    listeners.forEach((f) => f())
  }
  return { env, request, release, listeners, flip }
}

const tick = () => new Promise((r) => setTimeout(r, 0))

describe('F9 screen stays on', () => {
  it('asks for a screen lock and releases it on stop', async () => {
    const f = fakeEnv()
    const stop = holdScreenOn(f.env)
    await tick()
    expect(f.request).toHaveBeenCalledWith('screen')
    stop()
    expect(f.release).toHaveBeenCalledTimes(1)
    expect(f.listeners.size).toBe(0)
  })

  it('asks again when the app comes back to the front (the browser drops the lock in the background)', async () => {
    const f = fakeEnv()
    const stop = holdScreenOn(f.env)
    await tick()
    f.flip('hidden')
    f.flip('visible')
    await tick()
    expect(f.request).toHaveBeenCalledTimes(2)
    stop()
  })

  it('a phone without the Wake Lock API carries on as before', () => {
    const f = fakeEnv({ supported: false })
    const stop = holdScreenOn(f.env)
    expect(() => stop()).not.toThrow()
    expect(f.listeners.size).toBe(0)
  })

  it('DENY: a refused lock (battery saver) never throws or breaks the screen', async () => {
    const f = fakeEnv({ refuse: true })
    const stop = holdScreenOn(f.env)
    await tick()
    expect(f.request).toHaveBeenCalled()
    expect(() => stop()).not.toThrow()
    expect(f.release).not.toHaveBeenCalled()
  })

  it('a lock granted after stop is released at once, never held', async () => {
    const f = fakeEnv()
    const stop = holdScreenOn(f.env)
    stop()
    await tick()
    expect(f.release).toHaveBeenCalledTimes(1)
  })

  it('does not ask while the app is in the background', async () => {
    const f = fakeEnv({ visible: false })
    const stop = holdScreenOn(f.env)
    await tick()
    expect(f.request).not.toHaveBeenCalled()
    stop()
  })
})
