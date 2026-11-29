/** F9 face fill: inside the outline only, 4 px in from its edge; privacy wins; no face area → refused. */
import { describe, expect, it } from 'vitest'
import { fillFace, NoFaceArea } from './faceFill'

const W = 60
const H = 60

/** A noisy photo (every pixel different) and a round head mask, centre (30, 30), radius 15. */
function scene() {
  const data = new Uint8ClampedArray(W * H * 4)
  for (let i = 0; i < W * H; i++) {
    data[i * 4] = (i * 7) % 256
    data[i * 4 + 1] = (i * 13) % 256
    data[i * 4 + 2] = (i * 29) % 256
    data[i * 4 + 3] = 255
  }
  const mask = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x - 30) ** 2 + (y - 30) ** 2 <= 15 ** 2) mask[y * W + x] = 1
  return { img: { data, width: W, height: H }, original: data.slice(), mask }
}
const px = (d: Uint8ClampedArray, x: number, y: number) => [...d.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)]
const changed = (a: Uint8ClampedArray, b: Uint8ClampedArray, x: number, y: number) => px(a, x, y).join() !== px(b, x, y).join()

describe('F9 face fill', () => {
  it('ALLOW: covers the face inside the mask with one flat colour; the outline rim and the wall stay real', () => {
    const { img, original, mask } = scene()
    const res = fillFace(img, mask, [{ x: 22, y: 22, w: 16, h: 16 }], { x: 12, y: 12, w: 36, h: 36 })
    expect(res.headOutlineOk).toBe(true)
    // Centre covered, all with the same colour.
    expect(changed(img.data, original, 30, 30)).toBe(true)
    expect(px(img.data, 30, 30)).toEqual(px(img.data, 25, 34))
    // Within 4 px of the outline's edge: real pixels (the edge of the head stays).
    for (const [x, y] of [[30, 16], [30, 44], [16, 30], [44, 30], [30, 17], [19, 30]]) expect(changed(img.data, original, x, y)).toBe(false)
    // The wall around the head (outside the mask) is untouched.
    for (const [x, y] of [[13, 13], [46, 46], [30, 13]]) expect(changed(img.data, original, x, y)).toBe(false)
    // And the mask itself is never changed by the fill.
    expect(mask[30 * W + 30]).toBe(1)
  })

  it('both layers always: the head box alone (no detector find) still covers the face', () => {
    const { img, original, mask } = scene()
    const res = fillFace(img, mask, [], { x: 12, y: 12, w: 36, h: 36 })
    expect(res.headOutlineOk).toBe(true)
    expect(changed(img.data, original, 30, 30)).toBe(true)
  })

  it('DENY (privacy wins): face pixels the mask missed are covered too, and flagged', () => {
    const { img, original, mask } = scene()
    // The detector's face box reaches past the outline on the right (x 40–52).
    const res = fillFace(img, mask, [{ x: 36, y: 26, w: 16, h: 8 }], null)
    expect(res.headOutlineOk).toBe(false)
    expect(changed(img.data, original, 50, 30)).toBe(true) // outside the mask, inside the face box: covered
    expect(changed(img.data, original, 55, 30)).toBe(false) // outside the face box: untouched
  })

  it('DENY: no face area at all, or nothing inside the outline to cover → refused', () => {
    const { img, mask } = scene()
    expect(() => fillFace(img, mask, [], null)).toThrow(NoFaceArea)
    expect(() => fillFace(img, mask, [], { x: 0, y: 0, w: 5, h: 5 })).toThrow(NoFaceArea)
  })
})
