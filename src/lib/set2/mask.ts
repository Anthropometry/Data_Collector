/**
 * F9 outline mask, the pure parts (specs/F9-practice-set2.md, "Mask quality" and the BodyM r4
 * contract): the model's soft outline is snapped to the real edge with a guided filter (guided by the
 * photo), made pure black and white (edge softness 0), cleaned to one person, and checked: body not
 * touching the frame edge, and on the front and back no arm merged into the waist.
 * Masks are 1 byte per pixel: 1 = person, 0 = background.
 */
import type { Box } from '../blur'

export type Bin = Uint8Array

/** Mean over a (2r+1)² window, with summed-area tables: O(pixels), any radius. Edges shrink the window. */
export function boxMean(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const sat = new Float64Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += src[y * w + x]
      sat[(y + 1) * (w + 1) + x + 1] = sat[y * (w + 1) + x + 1] + row
    }
  }
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r)
    const y1 = Math.min(h - 1, y + r)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r)
      const x1 = Math.min(w - 1, x + r)
      const s = sat[(y1 + 1) * (w + 1) + x1 + 1] - sat[y0 * (w + 1) + x1 + 1] - sat[(y1 + 1) * (w + 1) + x0] + sat[y0 * (w + 1) + x0]
      out[y * w + x] = s / ((y1 - y0 + 1) * (x1 - x0 + 1))
    }
  }
  return out
}

/**
 * Guided filter (He, Sun and Tang): the soft outline `p` follows the edges of the photo `guide`
 * (grey, 0–1). Radius in pixels; eps sets how strongly edges are followed (smaller = sharper).
 */
export function guidedFilter(guide: Float32Array, p: Float32Array, w: number, h: number, r: number, eps: number): Float32Array {
  const n = w * h
  const mI = boxMean(guide, w, h, r)
  const mP = boxMean(p, w, h, r)
  const ip = new Float32Array(n)
  const ii = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    ip[i] = guide[i] * p[i]
    ii[i] = guide[i] * guide[i]
  }
  const mIP = boxMean(ip, w, h, r)
  const mII = boxMean(ii, w, h, r)
  const a = new Float32Array(n)
  const b = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const cov = mIP[i] - mI[i] * mP[i]
    const v = mII[i] - mI[i] * mI[i]
    a[i] = cov / (v + eps)
    b[i] = mP[i] - a[i] * mI[i]
  }
  const mA = boxMean(a, w, h, r)
  const mB = boxMean(b, w, h, r)
  const q = new Float32Array(n)
  for (let i = 0; i < n; i++) q[i] = mA[i] * guide[i] + mB[i]
  return q
}

/** Bilinear resize of a soft mask (values 0–1) to w × h. */
export function resizeSoft(src: ArrayLike<number>, sw: number, sh: number, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const fy = Math.min(sh - 1, Math.max(0, ((y + 0.5) * sh) / h - 0.5))
    const y0 = Math.floor(fy)
    const y1 = Math.min(sh - 1, y0 + 1)
    const ty = fy - y0
    for (let x = 0; x < w; x++) {
      const fx = Math.min(sw - 1, Math.max(0, ((x + 0.5) * sw) / w - 0.5))
      const x0 = Math.floor(fx)
      const x1 = Math.min(sw - 1, x0 + 1)
      const tx = fx - x0
      const top = src[y0 * sw + x0] * (1 - tx) + src[y0 * sw + x1] * tx
      const bot = src[y1 * sw + x0] * (1 - tx) + src[y1 * sw + x1] * tx
      out[y * w + x] = top * (1 - ty) + bot * ty
    }
  }
  return out
}

/** Pure black and white: edge softness exactly 0 (BodyM r4 contract). */
export function binarize(soft: ArrayLike<number>, threshold = 0.5): Bin {
  const out = new Uint8Array(soft.length)
  for (let i = 0; i < soft.length; i++) out[i] = soft[i] >= threshold ? 1 : 0
  return out
}

/** Connected parts of the person pixels (4-neighbours). Sizes sorted largest first; labels per pixel (0 = none). */
export function components(bin: Bin, w: number, h: number): { labels: Int32Array; sizes: { label: number; size: number }[] } {
  const labels = new Int32Array(w * h)
  const sizes: { label: number; size: number }[] = []
  const stack = new Int32Array(w * h)
  let next = 0
  for (let start = 0; start < bin.length; start++) {
    if (!bin[start] || labels[start]) continue
    next++
    let top = 0
    stack[top++] = start
    labels[start] = next
    let size = 0
    while (top) {
      const i = stack[--top]
      size++
      const x = i % w
      const y = (i - x) / w
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]
      for (const j of nb) {
        if (j >= 0 && bin[j] && !labels[j]) {
          labels[j] = next
          stack[top++] = j
        }
      }
    }
    sizes.push({ label: next, size })
  }
  sizes.sort((a, b) => b.size - a.size)
  return { labels, sizes }
}

export type MaskProblem = 'empty' | 'two_people' | 'edge'

/** A second part at least this share of the largest is another person (or a merged bystander). */
export const SECOND_PERSON_SHARE = 0.2
/** The person must cover at least this share of the frame. */
export const MIN_PERSON_SHARE = 0.01

/**
 * Keeps only the largest person; small specks elsewhere are dropped. Refuses: no person, a second
 * person-sized part, or the body touching the frame edge (spec, like the notebook's photo.clean).
 */
export function cleanMask(bin: Bin, w: number, h: number): { mask: Bin; problem: MaskProblem | null } {
  const { labels, sizes } = components(bin, w, h)
  const empty = new Uint8Array(w * h)
  if (!sizes.length || sizes[0].size < MIN_PERSON_SHARE * w * h) return { mask: empty, problem: 'empty' }
  if (sizes.length > 1 && sizes[1].size >= SECOND_PERSON_SHARE * sizes[0].size) return { mask: empty, problem: 'two_people' }
  const keep = sizes[0].label
  const mask = new Uint8Array(w * h)
  for (let i = 0; i < mask.length; i++) mask[i] = labels[i] === keep ? 1 : 0
  for (let x = 0; x < w; x++) if (mask[x] || mask[(h - 1) * w + x]) return { mask, problem: 'edge' }
  for (let y = 0; y < h; y++) if (mask[y * w] || mask[y * w + w - 1]) return { mask, problem: 'edge' }
  return { mask, problem: null }
}

export interface Px {
  x: number
  y: number
}

/**
 * Front and back (BodyM pose): is there background between each forearm and the waist? Looks along
 * rows from the elbow down to the wrist, from the middle of the hips outwards past the wrist:
 * person (torso) → background → person (arm). Each side needs a gap on at least `share` of those rows.
 * Null when the points needed are missing (the collector's review question still asks).
 */
export function armsApart(
  mask: Bin,
  w: number,
  h: number,
  pts: { hipMid: Px; left: { elbow: Px; wrist: Px }; right: { elbow: Px; wrist: Px } },
  share = 0.25,
): boolean | null {
  const side = (elbow: Px, wrist: Px): boolean | null => {
    const y0 = Math.max(0, Math.round(Math.min(elbow.y, wrist.y)))
    const y1 = Math.min(h - 1, Math.round(Math.max(elbow.y, wrist.y)))
    if (y1 - y0 < 3) return null
    const dir = Math.sign(wrist.x - pts.hipMid.x) || 1
    const reach = Math.abs(wrist.x - pts.hipMid.x) + Math.max(6, w * 0.02)
    let rows = 0
    let gaps = 0
    for (let y = y0; y <= y1; y++) {
      rows++
      let state = 0 // 0: in torso, 1: gap seen, 2: arm after the gap
      for (let d = 0; d <= reach; d++) {
        const x = Math.round(pts.hipMid.x + dir * d)
        if (x < 0 || x >= w) break
        const on = mask[y * w + x] === 1
        if (state === 0 && !on) state = 1
        else if (state === 1 && on) {
          state = 2
          break
        }
      }
      if (state === 2) gaps++
    }
    return rows ? gaps / rows >= share : null
  }
  const l = side(pts.left.elbow, pts.left.wrist)
  const r = side(pts.right.elbow, pts.right.wrist)
  if (l === null || r === null) return null
  return l && r
}

/** First and last rows with any person pixel. */
export function topBottom(mask: Bin, w: number, h: number): { top: number; bottom: number } | null {
  let top = -1
  let bottom = -1
  for (let y = 0; y < h; y++) {
    let any = false
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) {
        any = true
        break
      }
    }
    if (any) {
      if (top < 0) top = y
      bottom = y
    }
  }
  return top < 0 ? null : { top, bottom }
}

/** The smallest box around the person pixels. */
export function maskBox(mask: Bin, w: number, h: number): Box | null {
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/** RGBA pixels for the PNG: person white, background black, fully opaque, nothing in between. */
export function maskToRgba(mask: Bin): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(mask.length * 4)
  for (let i = 0; i < mask.length; i++) {
    const v = mask[i] ? 255 : 0
    out[i * 4] = v
    out[i * 4 + 1] = v
    out[i * 4 + 2] = v
    out[i * 4 + 3] = 255
  }
  return out
}

/** Grey (0–1) from RGBA pixels, for the guided filter. */
export function toGrey(rgba: ArrayLike<number>, n: number): Float32Array {
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) out[i] = (0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]) / 255
  return out
}
