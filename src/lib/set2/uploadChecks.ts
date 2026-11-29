/**
 * F10 photos chosen from the gallery (specs/F10-photo-upload.md): the extra BodyM checks that the
 * in-app camera gets from its live view. Pure functions, run on the phone before anything is kept.
 * Body points are MediaPipe pose fractions (0–1) of the photo.
 */
import type { Person, Point } from '../pose'
import type { ViewName } from './framing'

/** Smallest photo accepted (a WhatsApp-sized photo, about 1600 × 1200, passes). */
export const UPLOAD_MIN = { long: 960, short: 540 } as const
/** Larger files are refused before they are opened (phones run out of memory). */
export const MAX_FILE_BYTES = 25 * 1024 * 1024
/** Head-to-heel line within this many degrees of upright. */
export const UPRIGHT_DEG = 10
/**
 * Sharpness floor: variance of the Laplacian of the grey picture inside the outline (grey 0–1).
 * Provisional: each view stores its value (mask_meta.sharpness) so it can be calibrated on practice photos.
 */
export const SHARP_MIN = 5e-5
/** Shoulder width ÷ torso length: below SIDE_MAX looks like a side view, above WIDE_MIN like front or back. */
export const SIDE_MAX = 0.25
export const WIDE_MIN = 0.5

const ok = (p: Point | undefined): p is Point => !!p && Number.isFinite(p.x) && Number.isFinite(p.y)
const mid = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

export type FileProblem = 'not_image' | 'file_too_big' | 'too_small'

/** File type and size, before opening it. HEIC/HEIF (iPhone) is allowed: it is turned into JPEG. */
export function checkFile(f: { type: string; name: string; size: number }): FileProblem | null {
  if (f.size > MAX_FILE_BYTES) return 'file_too_big'
  return isImageFile(f) ? null : 'not_image'
}

export function isHeic(f: { type: string; name: string }): boolean {
  return /^image\/hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name)
}

export function isImageFile(f: { type: string; name: string }): boolean {
  return /^image\/(jpeg|png|webp)$/i.test(f.type) || isHeic(f) || (!f.type && /\.(jpe?g|png|webp)$/i.test(f.name))
}

/** Pixel size, after opening (orientation already applied). */
export function checkSize(width: number, height: number): 'too_small' | null {
  return Math.max(width, height) < UPLOAD_MIN.long || Math.min(width, height) < UPLOAD_MIN.short ? 'too_small' : null
}

export type DateProblem = 'before_consent' | 'in_future'

/**
 * The photo's date: the file's own date, or (none given, as after WhatsApp) the time it is chosen
 * (Ryan, 29 Nov). With its own date it must be after the participant's record was started
 * (consent) and not in the future (a few minutes' clock slack).
 */
export function photoDate(
  fileMs: number | undefined,
  chosenAt: number,
  consentAt: string | null,
  slackMs = 5 * 60 * 1000,
): { at: string; source: 'file' | 'chosen' } | DateProblem {
  if (!fileMs || !Number.isFinite(fileMs) || fileMs <= 0) return { at: new Date(chosenAt).toISOString(), source: 'chosen' }
  if (fileMs > chosenAt + slackMs) return 'in_future'
  const consent = consentAt ? Date.parse(consentAt) : NaN
  if (Number.isFinite(consent) && fileMs < consent - slackMs) return 'before_consent'
  return { at: new Date(fileMs).toISOString(), source: 'file' }
}

/** Is the body upright in the photo (mid-shoulder to mid-ankle within UPRIGHT_DEG of vertical)? */
export function upright(p: Person, width: number, height: number): boolean | null {
  if (![p[11], p[12], p[27], p[28]].every(ok)) return null
  const top = mid(p[11], p[12])
  const bottom = mid(p[27], p[28])
  const dx = (bottom.x - top.x) * width
  const dy = (bottom.y - top.y) * height
  if (dy <= 0) return false // upside down
  return (Math.atan2(Math.abs(dx), dy) * 180) / Math.PI <= UPRIGHT_DEG
}

/** Shoulder width ÷ torso length, in pixels; null when the points are missing. */
export function shoulderRatio(p: Person, width: number, height: number): number | null {
  if (![p[11], p[12], p[23], p[24]].every(ok)) return null
  const sw = Math.hypot((p[11].x - p[12].x) * width, (p[11].y - p[12].y) * height)
  const s = mid(p[11], p[12])
  const h = mid(p[23], p[24])
  const torso = Math.hypot((h.x - s.x) * width, (h.y - s.y) * height)
  return torso > 0 ? sw / torso : null
}

/**
 * Which view the photo clearly is not. Refuses only on clear signs: narrow shoulders for front or
 * back (a side photo), wide shoulders for side (a front or back photo), a face found on a back
 * photo (a front photo). Returns the view it looks like, or null when it fits (or is unclear).
 */
export function wrongView(asked: ViewName, p: Person, width: number, height: number, faces: number): ViewName | null {
  const r = shoulderRatio(p, width, height)
  if (r !== null && asked !== 'side' && r < SIDE_MAX) return 'side'
  if (r !== null && asked === 'side' && r > WIDE_MIN) return faces > 0 ? 'front' : 'back'
  if (asked === 'back' && faces > 0) return 'front'
  return null
}

/** Variance of the 4-neighbour Laplacian over the pixels inside the outline (`inside` = 1). */
export function sharpness(grey: ArrayLike<number>, w: number, h: number, inside: ArrayLike<number>): number {
  let n = 0
  let sum = 0
  let sq = 0
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      if (!inside[i]) continue
      const l = grey[i - 1] + grey[i + 1] + grey[i - w] + grey[i + w] - 4 * grey[i]
      n++
      sum += l
      sq += l * l
    }
  if (!n) return 0
  const m = sum / n
  return sq / n - m * m
}
