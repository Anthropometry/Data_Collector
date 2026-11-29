/**
 * F9 camera (specs/F9-practice-set2.md), the live part, pure: no level lock; head and feet bands;
 * one still person; then "3, 2, 1". Points follow MediaPipe's pose landmarker (fractions 0–1):
 * 0–10 head, 11–12 shoulders, 13–14 elbows, 15–16 wrists, 23–24 hips, 25–26 knees, 27–28 ankles,
 * 29–30 heels, 31–32 toes.
 */
import type { Person, Point } from '../pose'
import type { Tilt } from '../level'

export type ViewName = 'front' | 'side' | 'back'
export const VIEWS: readonly ViewName[] = ['front', 'side', 'back']

/** Clear space kept above the head and below the heels (spec: about 5% of the frame each). */
export const BAND = 0.05
/** The person should fill at least this share of the height between the bands, or "Zoom in". */
export const MIN_FILL = 0.6
/** Sideways, the body keeps off the frame edges by this share of the width. */
export const SIDE_MARGIN = 0.02

const HEAD = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
const FEET = [29, 30, 31, 32]
const STILL_POINTS = [11, 12, 23, 24, 27, 28]

const ok = (p: Point | undefined): p is Point => !!p && Number.isFinite(p.x) && Number.isFinite(p.y)
const pick = (p: Person, idx: number[]) => idx.map((i) => p[i]).filter(ok)
const mean = (ps: Point[]) => ({ x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: ps.reduce((a, p) => a + p.y, 0) / ps.length })

/** Head top (estimate) and lowest foot point, as fractions of the frame height; null if unknown. */
export function bodySpan(p: Person): { top: number; bottom: number; left: number; right: number } | null {
  const head = pick(p, HEAD)
  const feet = pick(p, FEET)
  const sh = pick(p, [11, 12])
  const hips = pick(p, [23, 24])
  if (!head.length || !feet.length || !sh.length || !hips.length) return null
  // About half a head above the eyes and nose; head size from the torso (works from the side too).
  const torso = mean(hips).y - mean(sh).y
  const top = mean(head).y - Math.max(0.02, torso * 0.3)
  const bottom = Math.max(...feet.map((f) => f.y))
  const xs = p.filter(ok).map((q) => q.x)
  return { top, bottom, left: Math.min(...xs), right: Math.max(...xs) }
}

export type LiveProblem = 'no_person' | 'other_people' | 'head_band' | 'feet_band' | 'side_edge' | 'too_small'

/** The participant: the tallest person found (bystanders are usually further away). */
export function tallest(people: readonly Person[]): Person | null {
  let best: Person | null = null
  let span = -1
  for (const p of people) {
    const s = bodySpan(p)
    if (s && s.bottom - s.top > span) {
      best = p
      span = s.bottom - s.top
    }
  }
  return best
}

/** Is the whole participant between the bands, big enough and alone? */
export function checkBands(people: readonly Person[]): LiveProblem | null {
  const main = tallest(people)
  if (!main) return 'no_person'
  if (people.length > 1) return 'other_people'
  const s = bodySpan(main)!
  if (s.top < BAND) return 'head_band'
  if (s.bottom > 1 - BAND) return 'feet_band'
  if (s.left < SIDE_MARGIN || s.right > 1 - SIDE_MARGIN) return 'side_edge'
  if ((s.bottom - s.top) / (1 - 2 * BAND) < MIN_FILL) return 'too_small'
  return null
}

/** Front and back: are the wrists held out from the hips? (a hint only; the mask decides). */
export function armsAway(p: Person): boolean | null {
  const sh = pick(p, [11, 12])
  const [lw, rw, lh, rh] = [p[15], p[16], p[23], p[24]]
  if (sh.length !== 2 || ![lw, rw, lh, rh].every(ok)) return null
  const width = Math.abs(sh[0].x - sh[1].x)
  const gap = Math.min(Math.abs(lw.x - lh.x), Math.abs(rw.x - rh.x))
  return gap > width * 0.35
}

/** Plain words for the collector. */
export function liveHint(problem: LiveProblem | null, view: ViewName, arms: boolean | null): string {
  switch (problem) {
    case 'no_person':
      return 'Can’t see the whole person yet.'
    case 'other_people':
      return 'Wait until nobody else is in the picture.'
    case 'head_band':
      return 'Leave space above the head: step back or zoom out.'
    case 'feet_band':
      return 'Leave space below the feet: step back or zoom out.'
    case 'side_edge':
      return 'Step back or zoom out: the whole body must be inside the picture.'
    case 'too_small':
      return 'Zoom in: the person should fill the space between the bands.'
    default:
      if (view !== 'side' && arms === false) return 'Arms a little away from the body.'
      return 'Good. Ask the person to stay still.'
  }
}

/** How far the body moved between two live frames, as a share of the body's height. */
export function movement(a: Person, b: Person): number {
  const sa = bodySpan(a)
  const sb = bodySpan(b)
  if (!sa || !sb) return Infinity
  const h = Math.max(0.05, sb.bottom - sb.top)
  const d = STILL_POINTS.filter((i) => ok(a[i]) && ok(b[i])).map((i) => Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y))
  return d.length ? Math.max(...d) / h : Infinity
}

/** Still = moved less than this share of the body's height since the last live frame. */
export const STILL_SHARE = 0.015
export const STILL_MS = 1000
export const COUNT_FROM = 3

/**
 * Shutter: ready (framed and still) for STILL_MS, then counts 3, 2, 1 (one per second) and fires.
 * Anything not ready resets it. `feed` returns null (not ready), 'hold' (still settling),
 * 3 | 2 | 1, or 0 exactly once when it fires.
 */
export function createShutter(stillMs = STILL_MS, countFrom = COUNT_FROM) {
  let since: number | null = null
  let fired = false
  return {
    feed(ready: boolean, now: number): number | 'hold' | null {
      if (!ready) {
        since = null
        fired = false
        return null
      }
      if (since === null) since = now
      const t = now - since
      if (t < stillMs) return 'hold'
      const left = countFrom * 1000 - (t - stillMs)
      if (left <= 0) {
        if (fired) return null
        fired = true
        return 0
      }
      return Math.ceil(left / 1000)
    },
    reset() {
      since = null
      fired = false
    },
  }
}

/** The soft tilt bar: never blocks. Green near upright, amber when leaning, grey with no reading. */
export const SOFT_LIMITS: Tilt = { pitch: 5, roll: 3 }
export function tiltLook(t: Tilt | null): 'green' | 'amber' | 'none' {
  if (!t) return 'none'
  return Math.abs(t.pitch) <= SOFT_LIMITS.pitch && Math.abs(t.roll) <= SOFT_LIMITS.roll ? 'green' : 'amber'
}

/** Body points kept with a view: no face points (spec). Pixels in the photo, rounded. */
export const BODY_POINT_NAMES: Record<string, number> = {
  left_shoulder: 11,
  right_shoulder: 12,
  left_hip: 23,
  right_hip: 24,
  left_knee: 25,
  right_knee: 26,
  left_ankle: 27,
  right_ankle: 28,
  left_heel: 29,
  right_heel: 30,
}
export function bodyPoints(p: Person, width: number, height: number): Record<string, { x: number; y: number }> {
  const out: Record<string, { x: number; y: number }> = {}
  for (const [name, i] of Object.entries(BODY_POINT_NAMES)) {
    const q = p[i]
    if (ok(q)) out[name] = { x: Math.round(q.x * width), y: Math.round(q.y * height) }
  }
  return out
}
