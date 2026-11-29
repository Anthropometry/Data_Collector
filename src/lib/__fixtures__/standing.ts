/** F9 test fixture: a standing person in MediaPipe's 33 points (fractions of the frame). */
import type { Person } from '../pose'

/** A standing person: head top near `top`, heels at `bottom` (fractions), centred at cx. */
export function standing(top = 0.1, bottom = 0.9, cx = 0.5, armOut = 0.12): Person {
  const h = bottom - top
  const p = Array.from({ length: 33 }, () => ({ x: cx, y: top + h * 0.5 }))
  const at = (i: number, x: number, y: number) => (p[i] = { x, y })
  for (let i = 0; i <= 10; i++) at(i, cx + (i % 2 ? 0.01 : -0.01), top + h * 0.07)
  at(11, cx - 0.08, top + h * 0.18)
  at(12, cx + 0.08, top + h * 0.18)
  at(13, cx - armOut * 0.9, top + h * 0.33)
  at(14, cx + armOut * 0.9, top + h * 0.33)
  at(15, cx - armOut - 0.03, top + h * 0.47)
  at(16, cx + armOut + 0.03, top + h * 0.47)
  at(23, cx - 0.05, top + h * 0.5)
  at(24, cx + 0.05, top + h * 0.5)
  at(25, cx - 0.05, top + h * 0.72)
  at(26, cx + 0.05, top + h * 0.72)
  at(27, cx - 0.05, bottom - h * 0.03)
  at(28, cx + 0.05, bottom - h * 0.03)
  at(29, cx - 0.05, bottom)
  at(30, cx + 0.05, bottom)
  at(31, cx - 0.06, bottom - 0.005)
  at(32, cx + 0.06, bottom - 0.005)
  return p
}
