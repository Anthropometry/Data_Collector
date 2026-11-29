/**
 * F9 look and feel: keep the screen on while measuring and on the camera, where the phone supports
 * it (Screen Wake Lock API). Phones without it simply behave as before; nothing here ever throws.
 * The lock is dropped by the browser when the app goes to the background, so it is asked for again
 * when the app comes back.
 */
import { useEffect } from 'react'

interface Sentinel {
  release(): Promise<void>
}
interface WakeLockApi {
  request(type: 'screen'): Promise<Sentinel>
}
interface Env {
  wakeLock?: WakeLockApi
  doc: { visibilityState: string; addEventListener(t: 'visibilitychange', f: () => void): void; removeEventListener(t: 'visibilitychange', f: () => void): void }
}

/** Holds the screen on until the returned stop function is called. */
export function holdScreenOn(env: Env): () => void {
  const api = env.wakeLock
  if (!api) return () => {}
  let sentinel: Sentinel | null = null
  let stopped = false

  const ask = () => {
    if (stopped || env.doc.visibilityState !== 'visible') return
    api.request('screen').then(
      (s) => {
        if (stopped) void s.release().catch(() => {})
        else sentinel = s
      },
      () => {}, // refused (battery saver, not allowed): carry on without it
    )
  }
  const onVisible = () => {
    if (env.doc.visibilityState === 'visible') ask()
  }

  ask()
  env.doc.addEventListener('visibilitychange', onVisible)
  return () => {
    stopped = true
    env.doc.removeEventListener('visibilitychange', onVisible)
    if (sentinel) void sentinel.release().catch(() => {})
    sentinel = null
  }
}

function browserEnv(): Env | null {
  if (typeof document === 'undefined' || typeof navigator === 'undefined') return null
  return { wakeLock: (navigator as Navigator & { wakeLock?: WakeLockApi }).wakeLock, doc: document }
}

/** React hook: the screen stays on while the component is shown. */
export function useScreenOn(active = true): void {
  useEffect(() => {
    if (!active) return
    const env = browserEnv()
    return env ? holdScreenOn(env) : undefined
  }, [active])
}
