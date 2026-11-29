/** F9 mask: pure black and white, one person, not touching the edge, arms apart, edge refinement. */
import { describe, expect, it } from 'vitest'
import { armsApart, binarize, boxMean, cleanMask, components, guidedFilter, maskBox, maskToRgba, resizeSoft, toGrey, topBottom } from './mask'

const W = 40
const H = 60

/** Draw filled rectangles of person pixels. */
function draw(rects: [number, number, number, number][], w = W, h = H) {
  const m = new Uint8Array(w * h)
  for (const [x, y, rw, rh] of rects) for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) m[yy * w + xx] = 1
  return m
}
/** A body: head, torso, legs; arms either apart (gap) or merged (touching the torso). */
const body = (armsGap: boolean) =>
  draw([
    [17, 4, 6, 6], // head
    [14, 10, 12, 22], // torso
    [15, 32, 4, 24], // left leg
    [21, 32, 4, 24], // right leg
    ...(armsGap
      ? ([
          [9, 11, 3, 20],
          [28, 11, 3, 20],
          [9, 11, 6, 2],
          [25, 11, 6, 2],
        ] as [number, number, number, number][])
      : ([
          [11, 11, 3, 20],
          [26, 11, 3, 20],
        ] as [number, number, number, number][])),
  ])

describe('F9 mask: pure black and white', () => {
  it('binarize gives only 0 and 1 (edge softness exactly 0); PNG pixels only black or white, opaque', () => {
    const bin = binarize(Float32Array.from([0, 0.2, 0.49, 0.5, 0.8, 1]))
    expect([...bin]).toEqual([0, 0, 0, 1, 1, 1])
    const rgba = maskToRgba(bin)
    for (let i = 0; i < bin.length; i++) {
      expect([0, 255]).toContain(rgba[i * 4])
      expect(rgba[i * 4 + 3]).toBe(255)
    }
  })
})

describe('F9 mask cleaning', () => {
  it('ALLOW: keeps the largest person, drops small specks', () => {
    const m = body(true)
    m[2 * W + 2] = 1 // a speck
    const { mask, problem } = cleanMask(m, W, H)
    expect(problem).toBeNull()
    expect(mask[2 * W + 2]).toBe(0)
    expect(topBottom(mask, W, H)).toEqual({ top: 4, bottom: 55 })
    expect(maskBox(mask, W, H)).toEqual({ x: 9, y: 4, w: 22, h: 52 })
  })

  it('DENY: two people, the body touching the edge, nobody', () => {
    expect(cleanMask(draw([[2, 5, 10, 40], [25, 5, 10, 40]]), W, H).problem).toBe('two_people')
    expect(cleanMask(draw([[10, 0, 10, 40]]), W, H).problem).toBe('edge')
    expect(cleanMask(draw([[10, 10, 10, H - 10]]), W, H).problem).toBe('edge')
    expect(cleanMask(draw([[0, 10, 10, 30]]), W, H).problem).toBe('edge')
    expect(cleanMask(new Uint8Array(W * H), W, H).problem).toBe('empty')
  })

  it('components: 4-neighbour parts, largest first', () => {
    const { sizes } = components(draw([[1, 1, 2, 2], [10, 10, 4, 4]]), W, H)
    expect(sizes.map((s) => s.size)).toEqual([16, 4])
  })
})

describe('F9 front: no arm merged into the waist', () => {
  const pts = { hipMid: { x: 20, y: 31 }, left: { elbow: { x: 10, y: 20 }, wrist: { x: 10, y: 30 } }, right: { elbow: { x: 29, y: 20 }, wrist: { x: 29, y: 30 } } }
  it('ALLOW: a gap between each forearm and the waist', () => {
    expect(armsApart(body(true), W, H, { ...pts, hipMid: { x: 20, y: 25 } })).toBe(true)
  })
  it('DENY: arms touching the torso', () => {
    expect(armsApart(body(false), W, H, { ...pts, hipMid: { x: 20, y: 25 }, left: { elbow: { x: 12, y: 20 }, wrist: { x: 12, y: 30 } }, right: { elbow: { x: 27, y: 20 }, wrist: { x: 27, y: 30 } } })).toBe(false)
  })
  it('unknown when the forearm is too short to judge', () => {
    expect(armsApart(body(true), W, H, { ...pts, left: { elbow: { x: 10, y: 29 }, wrist: { x: 10, y: 30 } } })).toBeNull()
  })
})

describe('F9 edge refinement', () => {
  it('box mean over a window; a constant stays constant', () => {
    const c = new Float32Array(25).fill(0.7)
    expect([...boxMean(c, 5, 5, 2)].every((v) => Math.abs(v - 0.7) < 1e-6)).toBe(true)
  })

  it('guided filter snaps a blurry outline to the photo edge', () => {
    // Photo: dark left half, bright right half (edge between x=9 and x=10). Outline: a soft ramp.
    const w = 20
    const h = 10
    const guide = new Float32Array(w * h)
    const soft = new Float32Array(w * h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        guide[y * w + x] = x >= 10 ? 0.9 : 0.1
        soft[y * w + x] = Math.min(1, Math.max(0, (x - 6) / 8))
      }
    const before = binarize(soft)
    const after = binarize(guidedFilter(guide, soft, w, h, 3, 1e-3))
    const firstOn = (m: Uint8Array) => [...m.subarray(5 * w, 6 * w)].indexOf(1)
    expect(firstOn(before)).toBe(10)
    expect(firstOn(after)).toBe(10)
    // Away from the edge the refined outline is solid on both sides.
    expect(after[5 * w + 2]).toBe(0)
    expect(after[5 * w + 17]).toBe(1)
  })

  it('resize keeps corners and is bilinear in between; grey from RGBA', () => {
    const up = resizeSoft([0, 1, 0, 1], 2, 2, 4, 4)
    expect(up[0]).toBe(0)
    expect(up[3]).toBe(1)
    expect(up[1]).toBeGreaterThan(0)
    expect(up[1]).toBeLessThan(1)
    expect(toGrey([255, 255, 255, 255, 0, 0, 0, 255], 2)[0]).toBeCloseTo(1)
  })
})
