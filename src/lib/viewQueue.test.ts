// @vitest-environment jsdom
/** F9 offline views: only captureView's views can be queued; mask → photo → row, in order; nothing lost on failure. */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { FieldDb } from './consentQueue'
import { captureView, type SafeView } from './set2/captureView'
import type { ViewName } from './set2/framing'
import { standing } from './__fixtures__/standing'
import { flushViews, saveView, viewsOnPhone, type ViewApi, type ViewShot } from './viewQueue'
import { syncSummary } from './sync'
import { viewApi, viewColumns } from '../data/views'

let db: FieldDb
afterEach(async () => {
  vi.restoreAllMocks()
  await db?.delete()
})

function fakeCanvas() {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      ({
        drawImage: vi.fn(),
        getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(120), width: w, height: h })),
        createImageData: vi.fn((w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h })),
        putImageData: vi.fn(),
        clearRect: vi.fn(),
      }) as unknown as CanvasRenderingContext2D,
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback, type?: string) {
    cb(new Blob([type === 'image/png' ? new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9]) : new Uint8Array([0xff, 0xd8, 0xff, 9, 9])]))
  })
}

async function made(view: ViewName = 'side'): Promise<SafeView> {
  fakeCanvas()
  let n = 0
  const data = (w: number, h: number) => {
    const d = new Float32Array(w * h)
    for (let y = Math.round(h * 0.09); y < Math.round(h * 0.92); y++) for (let x = Math.round(w * 0.4); x < Math.round(w * 0.6); x++) d[y * w + x] = 1
    return d
  }
  return captureView({} as CanvasImageSource, 300, 400, {
    pose: async (c) => (++n === 1 ? { people: [standing()], masks: [null] } : { people: [standing(0.09, 0.91)], masks: [{ data: data(c.width, c.height), width: c.width, height: c.height }] }),
    faces: async () => [],
  }, 1, view)
}

const shot = async (view: ViewName = 'side', takenAt = '2026-11-29T10:00:00Z', a4 = [{ x: 100, y: 380 }, { x: 200, y: 381 }]): Promise<ViewShot> => ({
  made: await made(view),
  pitch: 6.44,
  roll: -1.27,
  zoom: 1.84,
  takenAt,
  a4Points: a4,
  a4Side: 'long',
})
const who = (participantId: string, collectorId = 'me') => ({ collectorId, participantId, phoneModel: 'TECNO KI5' })

function api(over: Partial<ViewApi> = {}) {
  const calls: string[] = []
  const a: ViewApi = {
    upload: vi.fn(async (p, v, part) => void calls.push(`${part}:${p}:${v}`)),
    saveRow: vi.fn(async (p, v) => void calls.push(`row:${p}:${v}`)),
    ...over,
  }
  return { a, calls }
}

describe('F9 views on the phone', () => {
  it('ALLOW: a captured view is kept with rounded tilt, zoom, A4 points and the tool', async () => {
    db = new FieldDb('t-views-1')
    await saveView(db, who('p1'), await shot())
    const [row] = await db.views.toArray()
    expect(row).toMatchObject({ key: 'p1:side', view: 'side', pitch: 6.4, roll: -1.3, zoom: 1.8, a4Side: 'long', maskSent: false, photoSent: false, phoneModel: 'TECNO KI5' })
    expect(row.a4Points).toHaveLength(2)
    expect(row.tool).toMatch(/mediapipe/)
    expect(await viewsOnPhone(db, 'p1')).toEqual(['side'])
  })

  it('No A4 sheet: no points and no side', async () => {
    db = new FieldDb('t-views-2')
    await saveView(db, who('p1'), await shot('back', '2026-11-29T10:00:00Z', []))
    const [row] = await db.views.toArray()
    expect(row.a4Points).toEqual([])
    expect(row.a4Side).toBeNull()
  })

  it('DENY: an unblurred frame (anything captureView did not make) can never be queued', async () => {
    db = new FieldDb('t-views-3')
    const fake = { view: 'front', mask: new Uint8Array([0x89]), photo: new Uint8Array([0xff]), width: 10, height: 10 } as unknown as SafeView
    await expect(saveView(db, who('p1'), { ...(await shot()), made: fake })).rejects.toThrow('not_safe_view')
    await expect(saveView(db, who('p1'), { ...(await shot()), a4Points: [{ x: 1, y: 1 }] })).rejects.toThrow('a4_points')
    expect(await db.views.count()).toBe(0)
  })

  it('a retake replaces the view (one per participant and view)', async () => {
    db = new FieldDb('t-views-4')
    await saveView(db, who('p1'), await shot('side', '2026-11-29T10:00:00Z'))
    await saveView(db, who('p1'), await shot('side', '2026-11-29T10:05:00Z'))
    expect(await db.views.count()).toBe(1)
    expect((await db.views.get('p1:side'))!.takenAt).toBe('2026-11-29T10:05:00Z')
  })
})

describe('F9 sending views', () => {
  it('mask, then photo, then row; then kept only to show the participant (not waiting, not sent again)', async () => {
    db = new FieldDb('t-views-5')
    await saveView(db, who('p1'), await shot('back'))
    const { a, calls } = api()
    expect(await flushViews(db, 'me', a)).toBe(1)
    expect(calls).toEqual(['mask:p1:back', 'photo:p1:back', 'row:p1:back'])
    expect(await db.views.get('p1:back')).toMatchObject({ rowSent: true })
    expect((await syncSummary(db, 'me')).photos).toBe(0)
    const again = api()
    expect(await flushViews(db, 'me', again.a)).toBe(0)
    expect(again.calls).toEqual([])
  })

  it('DENY: a view of a participant already closed on this phone is removed as soon as it is sent', async () => {
    db = new FieldDb('t-views-5b')
    await saveView(db, who('p1'), await shot('back'))
    await db.shows.put({ participantId: 'p1', collectorId: 'me', card: null, shownCount: 0, sentCount: 0, closedAt: 'x' })
    await flushViews(db, 'me', api().a)
    expect(await db.views.count()).toBe(0)
  })

  it('DENY: a failed row keeps the view; the files already sent are not sent again', async () => {
    db = new FieldDb('t-views-6')
    await saveView(db, who('p1'), await shot('back'))
    const first = api({ saveRow: vi.fn(async () => Promise.reject(new Error('upload_409'))) })
    const fail = vi.fn(async () => {})
    expect(await flushViews(db, 'me', first.a, { ok: vi.fn(async () => {}), fail })).toBe(0)
    expect(fail).toHaveBeenCalledWith('photo', 'p1', expect.any(Error))
    expect(await db.views.get('p1:back')).toMatchObject({ maskSent: true, photoSent: true })
    const second = api()
    await flushViews(db, 'me', second.a)
    expect(second.calls).toEqual(['row:p1:back'])
    expect(await db.views.get('p1:back')).toMatchObject({ rowSent: true })
  })

  it('a participant skipped (consent or measurements not arrived) is left for later; others go', async () => {
    db = new FieldDb('t-views-7')
    await saveView(db, who('p1'), await shot('back'))
    await saveView(db, who('p2'), await shot('side'))
    const { a, calls } = api()
    await flushViews(db, 'me', a, undefined, new Set(['p1']))
    expect(calls).toEqual(['mask:p2:side', 'photo:p2:side', 'row:p2:side'])
    expect(await viewsOnPhone(db, 'p1')).toEqual(['back'])
  })

  it("DENY: another collector's views on the same phone are not sent with mine", async () => {
    db = new FieldDb('t-views-8')
    await saveView(db, who('p9', 'other'), await shot())
    const { a, calls } = api()
    expect(await flushViews(db, 'me', a)).toBe(0)
    expect(calls).toEqual([])
  })

  it('the sync summary counts waiting views as photos, with their bytes', async () => {
    db = new FieldDb('t-views-9')
    await saveView(db, who('p1'), await shot())
    const s = await syncSummary(db, 'me')
    expect(s.photos).toBe(1)
    expect(s.bytes).toBeGreaterThan(0)
    expect(s.participants[0]).toMatchObject({ participantId: 'p1', kinds: ['photo'] })
  })
})

describe('F9 view calls', () => {
  function client(insertError: unknown = null, updated: unknown[] = [{ id: 'x' }]) {
    const calls: { table: string; op: string; body?: unknown }[] = []
    const c = {
      auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) },
      from: (table: string) => ({
        insert: async (body: unknown) => {
          calls.push({ table, op: 'insert', body })
          return { error: insertError }
        },
        update: (body: unknown) => {
          calls.push({ table, op: 'update', body })
          const chain = { eq: () => chain, select: async () => ({ data: updated, error: null }) }
          return chain
        },
      }),
    }
    return { c: c as unknown as SupabaseClient, calls }
  }

  it('uploads the mask as PNG and the photo as JPEG to the views route, with the login', async () => {
    const fetchFn = vi.fn(async () => new Response('{}', { status: 201 }))
    const v = viewApi(client().c, fetchFn)
    await v.upload('p1', 'front', 'mask', new Uint8Array([1]))
    await v.upload('p1', 'front', 'photo', new Uint8Array([2]))
    expect(fetchFn).toHaveBeenNthCalledWith(1, '/api/views/p1/front/mask', expect.objectContaining({ method: 'PUT', headers: { 'content-type': 'image/png', authorization: 'Bearer tok' } }))
    expect(fetchFn).toHaveBeenNthCalledWith(2, '/api/views/p1/front/photo', expect.objectContaining({ headers: { 'content-type': 'image/jpeg', authorization: 'Bearer tok' } }))
  })

  it('DENY: a refused upload throws its status code (no message, no data)', async () => {
    const v = viewApi(client().c, async () => new Response('{}', { status: 415 }))
    await expect(v.upload('p1', 'front', 'mask', new Uint8Array([1]))).rejects.toThrow('upload_415')
  })

  it('inserts the row; on a retake (duplicate) updates the same view', async () => {
    const row = (await (async () => {
      db = new FieldDb('t-views-10')
      await saveView(db, who('p1'), await shot('back'))
      return (await db.views.toArray())[0]
    })())!
    const ok = client()
    await viewApi(ok.c).saveRow('p1', 'front', row)
    expect(ok.calls[0]).toMatchObject({ table: 'views', op: 'insert', body: { participant_id: 'p1', view: 'front', ...viewColumns(row) } })
    const dup = client({ code: '23505', message: 'duplicate key value violates unique constraint "views_participant_id_view_key"' })
    await viewApi(dup.c).saveRow('p1', 'front', row)
    expect(dup.calls.map((c) => c.op)).toEqual(['insert', 'update'])
    expect(JSON.stringify(viewColumns(row))).not.toMatch(/nose|eye|name|phone_number/)
  })
})
