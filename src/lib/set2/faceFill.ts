/**
 * F9 face fill, outline-safe (specs/F9-practice-set2.md "Face fill"). Pure, on RGBA pixels.
 * - The face area is the face detector's boxes plus the head box from the body points (both layers,
 *   always).
 * - Inside that area, only person pixels at least `inset` (4) px in from the outline's edge are
 *   covered, with one flat colour (the average of the covered pixels). The edge of the head and hair
 *   and the wall around it stay real pixels, so the outline is unchanged.
 * - Privacy wins over outline: pixels in a detected face box that the outline missed (outside the
 *   mask) are covered too, and the view is flagged head_outline_ok = false.
 * - No face area at all, or nothing to cover → refused ("Couldn't find the head; take again").
 */
import { clampBox, type Box, type Pixels } from '../blur'
import type { Bin } from './mask'

export const FACE_INSET = 4

export class NoFaceArea extends Error {
  constructor() {
    super('no_face_area')
    this.name = 'NoFaceArea'
  }
}

export interface FillResult {
  headOutlineOk: boolean
  /** Pixels covered (for the tests and the record). */
  covered: number
}

const inBox = (b: Box, x: number, y: number) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h

export function fillFace(img: Pixels, mask: Bin, faces: readonly Box[], head: Box | null, inset = FACE_INSET): FillResult {
  const { width: w, height: h } = img
  const detector = faces.map((f) => clampBox(f, w, h)).filter((b) => b.w > 0 && b.h > 0)
  const headBox = head ? clampBox(head, w, h) : null
  const areas = [...detector, ...(headBox && headBox.w > 0 && headBox.h > 0 ? [headBox] : [])]
  if (!areas.length) throw new NoFaceArea()

  // Work only around the face area, padded by the inset (for the edge test).
  const x0 = Math.max(0, Math.min(...areas.map((a) => a.x)) - inset)
  const y0 = Math.max(0, Math.min(...areas.map((a) => a.y)) - inset)
  const x1 = Math.min(w, Math.max(...areas.map((a) => a.x + a.w)) + inset)
  const y1 = Math.min(h, Math.max(...areas.map((a) => a.y + a.h)) + inset)
  const rw = x1 - x0
  const rh = y1 - y0

  // Summed-area table of the mask in that region: a pixel is "inner" when every pixel within
  // `inset` (square) is person, so the outline's edge band stays real. Outside the frame counts as
  // background, so a head at the frame edge keeps its rim too.
  const sat = new Int32Array((rw + 1) * (rh + 1))
  for (let y = 0; y < rh; y++) {
    let row = 0
    for (let x = 0; x < rw; x++) {
      row += mask[(y0 + y) * w + x0 + x]
      sat[(y + 1) * (rw + 1) + x + 1] = sat[y * (rw + 1) + x + 1] + row
    }
  }
  const inner = (x: number, y: number) => {
    const ax = x - x0 - inset
    const ay = y - y0 - inset
    const bx = x - x0 + inset
    const by = y - y0 + inset
    if (ax < 0 || ay < 0 || bx >= rw || by >= rh) {
      // Near the region's edge: check directly (rare; the region is padded by the inset).
      for (let yy = y - inset; yy <= y + inset; yy++)
        for (let xx = x - inset; xx <= x + inset; xx++) if (xx < 0 || yy < 0 || xx >= w || yy >= h || !mask[yy * w + xx]) return false
      return true
    }
    const s = sat[(by + 1) * (rw + 1) + bx + 1] - sat[ay * (rw + 1) + bx + 1] - sat[(by + 1) * (rw + 1) + ax] + sat[ay * (rw + 1) + ax]
    return s === (2 * inset + 1) * (2 * inset + 1)
  }

  const cover: number[] = []
  let missed = 0
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (!areas.some((a) => inBox(a, x, y))) continue
      const i = y * w + x
      if (mask[i]) {
        if (inner(x, y)) cover.push(i)
      } else if (detector.some((d) => inBox(d, x, y))) {
        // A face pixel the outline missed: covered anyway (privacy wins), outline flagged.
        cover.push(i)
        missed++
      }
    }
  }
  if (!cover.length) throw new NoFaceArea()

  let r = 0
  let g = 0
  let b = 0
  for (const i of cover) {
    r += img.data[i * 4]
    g += img.data[i * 4 + 1]
    b += img.data[i * 4 + 2]
  }
  r = Math.round(r / cover.length)
  g = Math.round(g / cover.length)
  b = Math.round(b / cover.length)
  for (const i of cover) {
    img.data[i * 4] = r
    img.data[i * 4 + 1] = g
    img.data[i * 4 + 2] = b
  }
  return { headOutlineOk: missed === 0, covered: cover.length }
}
