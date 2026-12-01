// @vitest-environment jsdom
/**
 * F10 a gallery photo → a view, through captureView: file and date refused before opening; HEIC
 * turned into JPEG; too small refused; the BodyM checks; the opened picture always closed; the
 * result is a registered SafeView marked "upload". The original is never kept.
 */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FieldDb } from '../consentQueue'
import { saveView } from '../viewQueue'
import { viewColumns } from '../../data/views'
import type { CameraTools } from '../capture'
import type { Mask, Person } from '../pose'
import { standing } from '../__fixtures__/standing'
import { isSafeView, ViewRefused, type ViewRefusal } from './captureView'
import { openPhoto, PhotoRefused, photoRefusalText, viewFromPhoto, type PhotoEnv, type PhotoProblem } from './photoFile'
import type { ViewName } from './framing'

afterEach(() => vi.restoreAllMocks())

const W = 540
const H = 960
const NOW = Date.parse('2026-11-29T10:30:00Z')
const CONSENT = '2026-11-29T10:00:00Z'

/** Fake canvases; `detail` gives a sharp (chequered) picture, otherwise flat grey (blurred). */
function fakeCanvas(detail = true) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      ({
        drawImage: vi.fn(),
        getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => {
          const d = new Uint8ClampedArray(w * h * 4)
          for (let i = 0; i < w * h; i++) d.fill(detail && ((i % w) + Math.floor(i / w)) % 2 ? 200 : 90, i * 4, i * 4 + 3)
          return { data: d, width: w, height: h }
        }),
        createImageData: vi.fn((w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h })),
        putImageData: vi.fn(),
        clearRect: vi.fn(),
      }) as unknown as CanvasRenderingContext2D,
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback, type?: string) {
    cb(new Blob([type === 'image/png' ? new Uint8Array([0x89, 0x50, 0x4e, 0x47]) : new Uint8Array([0xff, 0xd8, 0xff])]))
  })
}

function cropMask(w: number, h: number): Mask {
  const data = new Float32Array(w * h)
  const fill = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = Math.round(y0 * h); y < Math.round(y1 * h); y++) for (let x = Math.round(x0 * w); x < Math.round(x1 * w); x++) data[y * w + x] = 1
  }
  fill(0.44, 0.09, 0.56, 0.2)
  fill(0.36, 0.2, 0.64, 0.5)
  fill(0.38, 0.5, 0.48, 0.92)
  fill(0.52, 0.5, 0.62, 0.92)
  return { data, width: w, height: h }
}

const shoulders = (p: Person, half: number): Person => p.map((q, i) => (i === 11 ? { x: 0.5 - half, y: q.y } : i === 12 ? { x: 0.5 + half, y: q.y } : q))

function tools(people: Person[] = [shoulders(standing(0.1, 0.9), 0.12)], faces: CameraTools['faces'] = async () => []): CameraTools {
  let call = 0
  return {
    pose: async (c) => (++call === 1 ? { people, masks: people.map(() => null) } : { people: [standing(0.09, 0.91)], masks: [cropMask(c.width, c.height)] }),
    faces,
  }
}

function photoEnv(o: { w?: number; h?: number; heicFails?: boolean; openFails?: (b: Blob) => boolean } = {}) {
  const close = vi.fn()
  const env: PhotoEnv = {
    open: vi.fn(async (b: Blob) => {
      if (o.openFails?.(b)) throw new Error('cannot decode')
      return { width: o.w ?? 1200, height: o.h ?? 1600, close } as unknown as ImageBitmap
    }),
    heicToJpeg: vi.fn(async () => {
      if (o.heicFails) throw new Error('no')
      return new Blob([new Uint8Array([0xff, 0xd8])], { type: 'image/jpeg' })
    }),
  }
  return { env, close }
}

const file = (o: { type?: string; name?: string; size?: number; lastModified?: number } = {}) => {
  const f = new File([new Uint8Array(o.size ?? 10)], o.name ?? 'IMG_1.jpg', { type: o.type ?? 'image/jpeg', lastModified: o.lastModified ?? Date.parse('2026-11-29T10:20:00Z') })
  return f
}

async function refusal(p: Promise<unknown>): Promise<PhotoProblem | ViewRefusal> {
  try {
    await p
  } catch (e) {
    if (e instanceof PhotoRefused || e instanceof ViewRefused) return e.reason
    throw e
  }
  throw new Error('not refused')
}

/** The 1200 × 1600 photo stands in for a W × H one in the fake canvas (sizes come from the opened picture). */
const run = (view: ViewName, o: { tools?: CameraTools; env?: PhotoEnv; f?: File; consent?: string | null } = {}) =>
  viewFromPhoto(o.f ?? file(), view, o.consent === undefined ? CONSENT : o.consent, o.tools ?? tools(), o.env ?? photoEnv({ w: W * 4, h: H * 4 }).env, NOW)

describe('F10 opening the chosen file', () => {
  it('DENY: not a picture, too big, unreadable, too small; the opened picture is closed', async () => {
    const { env, close } = photoEnv({ w: 480, h: 640 })
    expect(await refusal(openPhoto(file({ type: 'video/mp4', name: 'a.mp4' }), env))).toBe('not_image')
    expect(await refusal(openPhoto(file({ size: 26 * 1024 * 1024 }), env))).toBe('file_too_big')
    expect(await refusal(openPhoto(file(), env))).toBe('too_small')
    expect(close).toHaveBeenCalled()
    expect(await refusal(openPhoto(file(), photoEnv({ openFails: () => true }).env))).toBe('cant_read')
    expect(photoRefusalText('too_small')).toMatch(/too small/)
  })

  it('HEIC the browser cannot open is turned into JPEG first; if that fails too, refused', async () => {
    const heic = file({ type: 'image/heic', name: 'IMG_9.HEIC' })
    const ok = photoEnv({ openFails: (b) => b.type === 'image/heic' })
    const img = await openPhoto(heic, ok.env)
    expect(ok.env.heicToJpeg).toHaveBeenCalledWith(heic)
    expect(img.width).toBe(1200)
    const bad = photoEnv({ openFails: (b) => b.type === 'image/heic', heicFails: true })
    expect(await refusal(openPhoto(heic, bad.env))).toBe('cant_read')
  })

  it('DENY: a photo dated before the consent or in the future is refused before it is opened', async () => {
    const { env } = photoEnv()
    expect(await refusal(run('back', { env, f: file({ lastModified: Date.parse('2026-11-28T10:00:00Z') }) }))).toBe('before_consent')
    expect(await refusal(run('back', { env, f: file({ lastModified: Date.parse('2026-11-30T10:00:00Z') }) }))).toBe('in_future')
    expect(env.open).not.toHaveBeenCalled()
    expect(photoRefusalText('before_consent')).toBe('Only photos taken during this visit, after consent, can be used.')
  })
})

describe('F10 the BodyM checks on a gallery photo', () => {
  it('ALLOW: a back photo → a registered view marked upload, with its date and sharpness; picture closed', async () => {
    fakeCanvas()
    const { env, close } = photoEnv({ w: W, h: H })
    const r = await run('back', { env })
    expect(isSafeView(r.made)).toBe(true)
    expect(r.made.source).toBe('upload')
    expect(r.made.width).toBe(W) // the whole photo, not the camera's 3:4 crop
    expect(r.made.maskMeta.sharpness).toBeGreaterThan(0)
    expect(r.photoDate).toEqual({ at: '2026-11-29T10:20:00.000Z', source: 'file' })
    expect(close).toHaveBeenCalled()
  })

  it('a photo without a date (WhatsApp) uses the time it was chosen', async () => {
    fakeCanvas()
    const f = file()
    Object.defineProperty(f, 'lastModified', { value: 0 })
    const r = await run('back', { f, env: photoEnv({ w: W, h: H }).env })
    expect(r.photoDate).toEqual({ at: new Date(NOW).toISOString(), source: 'chosen' })
  })

  it('DENY: landscape, the head in the top band, the person too small, leaning', async () => {
    fakeCanvas()
    expect(await refusal(run('back', { env: photoEnv({ w: H, h: W }).env }))).toBe('landscape')
    expect(await refusal(run('back', { env: photoEnv({ w: W, h: H }).env, tools: tools([shoulders(standing(0.02, 0.9), 0.12)]) }))).toBe('bands')
    expect(await refusal(run('back', { env: photoEnv({ w: W, h: H }).env, tools: tools([shoulders(standing(0.35, 0.65), 0.12)]) }))).toBe('too_small_person')
    const leaning = shoulders(standing(0.1, 0.9), 0.12).map((q, i) => (i === 27 || i === 28 ? { x: q.x + 0.25, y: q.y } : q))
    expect(await refusal(run('back', { env: photoEnv({ w: W, h: H }).env, tools: tools([leaning]) }))).toBe('not_upright')
  })

  it('DENY: the wrong view (a side photo for back; a face on a back photo); the message names both', async () => {
    fakeCanvas()
    const env = photoEnv({ w: W, h: H }).env
    let err: unknown
    try {
      await run('back', { env, tools: tools([shoulders(standing(0.1, 0.9), 0.02)]) })
    } catch (e) {
      err = e
    }
    expect(err).toBeInstanceOf(ViewRefused)
    expect((err as ViewRefused).looksLike).toBe('side')
    expect(await refusal(run('back', { env, tools: tools(undefined, async () => [{ x: 130, y: 40, w: 40, h: 40 }]) }))).toBe('wrong_view')
  })

  it('DENY: a blurred photo; someone else in it; no camera tools (fail closed)', async () => {
    fakeCanvas(false)
    const env = photoEnv({ w: W, h: H }).env
    expect(await refusal(run('back', { env }))).toBe('blurred')
    fakeCanvas()
    expect(await refusal(run('back', { env, tools: tools([standing(0.1, 0.9), standing(0.3, 0.6, 0.8)]) }))).toBe('other_people')
    expect(await refusal(viewFromPhoto(file(), 'back', CONSENT, null, env, NOW))).toBe('no_tools')
  })
})

describe('F10 a gallery view on the phone and to the server', () => {
  it('kept with source upload, its date, no zoom; DENY saving an upload without its date', async () => {
    fakeCanvas()
    const r = await run('back', { env: photoEnv({ w: W, h: H }).env })
    const db = new FieldDb('t-f10-queue')
    const who = { collectorId: 'me', participantId: 'p1', phoneModel: null }
    const shot = { made: r.made, pitch: null, roll: null, zoom: 1.5, takenAt: '2026-11-29T10:31:00Z', photoDate: r.photoDate, a4Points: [], a4Side: 'long' as const }
    await expect(saveView(db, who, { ...shot, photoDate: null })).rejects.toThrow('photo_date')
    await saveView(db, who, shot)
    const row = (await db.views.get('p1:back'))!
    expect(row).toMatchObject({ source: 'upload', zoom: null, pitch: null, photoTakenAt: '2026-11-29T10:20:00.000Z', photoDateSource: 'file' })
    expect(viewColumns(row)).toMatchObject({ source: 'upload', zoom: null, photo_taken_at: '2026-11-29T10:20:00.000Z', photo_date_source: 'file' })
    await db.delete()
  })
})
