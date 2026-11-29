// @vitest-environment jsdom
/**
 * F9 capture, end to end with a fake canvas and fake tools: the only way a view is made. Allowed
 * views come out with a pure black-and-white mask, a face-filled photo and no face points; every
 * refusal makes nothing; every canvas is emptied.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CameraTools } from '../capture'
import type { Mask, Person } from '../pose'
import { captureView, isSafeView, MASK_TOOL, refusalText, ViewRefused, type ViewRefusal } from './captureView'
import { standing } from '../__fixtures__/standing'

afterEach(() => vi.restoreAllMocks())

const W = 300
const H = 400

/** Fake canvases: image data of the requested size (a mid-grey picture), PNG/JPEG bytes on toBlob. */
function fakeCanvas() {
  const sizes: HTMLCanvasElement[] = []
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    sizes.push(this)
    return {
      drawImage: vi.fn(),
      getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(128), width: w, height: h })),
      createImageData: vi.fn((w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h })),
      putImageData: vi.fn(),
      clearRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback, type?: string) {
    cb(new Blob([type === 'image/png' ? new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]) : new Uint8Array([0xff, 0xd8, 0xff, 2])]))
  })
  return sizes
}

/** A person-shaped soft mask in crop space: head, torso, legs; arms apart or none. */
function cropMask(w: number, h: number, opts: { head?: boolean; arms?: boolean; edge?: boolean; torsoTop?: number } = {}): Mask {
  const data = new Float32Array(w * h)
  const fill = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = Math.round(y0 * h); y < Math.round(y1 * h); y++) for (let x = Math.round(x0 * w); x < Math.round(x1 * w); x++) data[y * w + x] = 1
  }
  if (opts.head !== false) fill(0.44, 0.09, 0.56, 0.2)
  fill(0.36, opts.torsoTop ?? 0.2, 0.64, 0.5) // torso
  fill(0.38, 0.5, 0.48, 0.92) // legs
  fill(0.52, 0.5, 0.62, 0.92)
  if (opts.arms) {
    fill(0.22, 0.22, 0.28, 0.5)
    fill(0.72, 0.22, 0.78, 0.5)
  }
  if (opts.edge) fill(0, 0.3, 0.4, 0.35)
  return { data, width: w, height: h }
}

function tools(o: { people?: Person[]; mask?: (w: number, h: number) => Mask; faces?: CameraTools['faces']; fail?: boolean } = {}): CameraTools {
  let call = 0
  return {
    pose: async (canvas) => {
      if (o.fail) throw new Error('model')
      call++
      const people = o.people ?? [standing(0.1, 0.9)]
      if (call === 1) return { people, masks: people.map(() => null) }
      // Second call: the crop. The person fills it (a margin around).
      return { people: [standing(0.09, 0.91)], masks: [(o.mask ?? ((w, h) => cropMask(w, h)))(canvas.width, canvas.height)] }
    },
    faces: o.faces ?? (async () => []),
  }
}

const refused = async (p: Promise<unknown>): Promise<ViewRefusal> => {
  try {
    await p
  } catch (e) {
    if (e instanceof ViewRefused) return e.reason
    throw e
  }
  throw new Error('not refused')
}

describe('F9 capture: allowed', () => {
  it('a side view: mask PNG + face-hidden JPEG, no face points, tool recorded, registered, canvases emptied', async () => {
    const canvases = fakeCanvas()
    const v = await captureView({} as CanvasImageSource, W, H, tools(), 1, 'side')
    expect(isSafeView(v)).toBe(true)
    expect(v.view).toBe('side')
    expect([...v.mask.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])
    expect([...v.photo.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff])
    expect(v.width).toBe(W)
    expect(v.height).toBe(H)
    expect(Object.keys(v.bodyPoints).join()).not.toMatch(/nose|eye|ear|mouth/)
    expect(v.tool).toBe(MASK_TOOL)
    expect(v.headTopY).toBeLessThan(v.heelY)
    expect(v.headOutlineOk).toBe(true)
    expect(v.maskMeta.frame).toEqual([W, H])
    expect(v.maskMeta.crop[2]).toBeGreaterThan(0)
    expect(canvases.length).toBeGreaterThanOrEqual(3)
    expect(canvases.every((c) => c.width === 0 && c.height === 0)).toBe(true)
    expect(Object.isFrozen(v)).toBe(true)
  })

  it('a face box past the outline is covered too and flagged (privacy wins)', async () => {
    fakeCanvas()
    const v = await captureView({} as CanvasImageSource, W, H, tools({ faces: async (c) => [{ x: 0, y: 0, w: c.width, h: c.height }] }), 1, 'back')
    expect(v.headOutlineOk).toBe(false)
    expect(v.facesDetected).toBeGreaterThan(0)
  })
})

describe('F9 capture: refused, nothing made', () => {
  it('DENY: no tools, or the tools fail (fail closed)', async () => {
    fakeCanvas()
    expect(await refused(captureView({} as CanvasImageSource, W, H, null, 1, 'front'))).toBe('no_tools')
    expect(await refused(captureView({} as CanvasImageSource, W, H, tools({ fail: true }), 1, 'front'))).toBe('tools_failed')
    expect(await refused(captureView({} as CanvasImageSource, W, H, tools({ faces: async () => Promise.reject(new Error('x')) }), 1, 'side'))).toBe('tools_failed')
  })

  it('DENY: nobody, or someone else in the picture', async () => {
    fakeCanvas()
    expect(await refused(captureView({} as CanvasImageSource, W, H, tools({ people: [] }), 1, 'side'))).toBe('no_person')
    expect(await refused(captureView({} as CanvasImageSource, W, H, tools({ people: [standing(0.1, 0.9), standing(0.3, 0.6, 0.8)] }), 1, 'side'))).toBe('other_people')
  })

  it('DENY: the body touching the frame edge', async () => {
    fakeCanvas()
    // Near the left edge the crop starts at the frame edge, so the outline reaching the crop edge touches it.
    expect(await refused(captureView({} as CanvasImageSource, W, H, tools({ people: [standing(0.1, 0.9, 0.2)], mask: (w, h) => cropMask(w, h, { edge: true }) }), 1, 'side'))).toBe('edge')
  })

  it('DENY: front view with the arms not apart from the waist', async () => {
    fakeCanvas()
    expect(await refused(captureView({} as CanvasImageSource, W, H, tools(), 1, 'front'))).toBe('arms_touching')
  })

  it('DENY: no face area inside the outline → "Couldn’t find the head; take again."', async () => {
    fakeCanvas()
    expect(await refused(captureView({} as CanvasImageSource, W, H, tools({ mask: (w, h) => cropMask(w, h, { head: false, torsoTop: 0.32 }) }), 1, 'side'))).toBe('no_head')
    expect(refusalText('no_head')).toBe('Couldn’t find the head; take again.')
  })

  it('every refusal has plain words', () => {
    for (const r of ['no_tools', 'tools_failed', 'no_person', 'other_people', 'empty', 'two_people', 'edge', 'arms_touching', 'no_head'] as ViewRefusal[]) expect(refusalText(r).length).toBeGreaterThan(10)
  })

  it('DENY: anything not made by captureView is not a safe view', () => {
    expect(isSafeView({ view: 'front', mask: new Uint8Array(), photo: new Uint8Array() })).toBe(false)
    expect(isSafeView(null)).toBe(false)
  })
})
