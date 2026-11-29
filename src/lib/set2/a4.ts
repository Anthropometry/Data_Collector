/**
 * F9 A4 sheet (specs/F9-practice-set2.md "A4 sheet"): the collector taps the two ends of the sheet's
 * front edge on the review photo. The edge length (29.7 cm long side, 21 cm short side) gives a scale
 * at the feet; the body's height in the mask (head top to heel row) at that scale is a cross-check of
 * the typed height. "No A4 sheet" stores no points, and the typed height alone is used.
 */
export interface Pt {
  x: number
  y: number
}

export type A4Side = 'long' | 'short'
export const A4_CM: Record<A4Side, number> = { long: 29.7, short: 21 }

/** Ryan's set-up (F9): the sheet lies with its long side towards the camera in every view. */
export const A4_SIDE_FOR_VIEW: Record<'front' | 'side' | 'back', A4Side> = { front: 'long', side: 'long', back: 'long' }

/** Taps closer than this (pixels) are not an edge. */
export const MIN_EDGE_PX = 20

/** Pixels per cm at the feet, or null if the two taps are not a usable edge. */
export function pxPerCm(points: readonly Pt[], side: A4Side): number | null {
  if (points.length !== 2) return null
  const d = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y)
  return d >= MIN_EDGE_PX ? d / A4_CM[side] : null
}

/** Height from the mask rows and the A4 scale, in cm (one decimal); null without a scale. */
export function heightFromA4(headTopY: number, heelY: number, points: readonly Pt[], side: A4Side): number | null {
  const s = pxPerCm(points, side)
  if (s === null || heelY <= headTopY) return null
  return Math.round(((heelY - headTopY + 1) / s) * 10) / 10
}

/** Spec: warn when the two heights differ by more than 3 cm ("Measure the height again"). */
export const CROSS_CHECK_CM = 3

export function heightDiffers(fromA4Cm: number | null, typedCm: number | null): boolean {
  if (fromA4Cm === null || typedCm === null) return false
  return Math.abs(fromA4Cm - typedCm) > CROSS_CHECK_CM
}

/** A tap on the shown photo (CSS pixels in a box of shownW × shownH) → photo pixels, kept inside. */
export function tapToPhoto(tap: Pt, shownW: number, shownH: number, photoW: number, photoH: number): Pt {
  const x = Math.min(photoW, Math.max(0, (tap.x / shownW) * photoW))
  const y = Math.min(photoH, Math.max(0, (tap.y / shownH) * photoH))
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }
}
