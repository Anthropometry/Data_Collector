// @vitest-environment jsdom
/**
 * F9d Show the participant (at most twice) and Close and save, offline: counted on the phone,
 * sent one opening at a time, the close only after the three views arrived; after closing nothing
 * of the participant can be viewed on the phone.
 */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { FieldDb } from './consentQueue'
import type { MeasureDraft } from './measureQueue'
import type { QueuedView } from './viewQueue'
import { closeShow, flushShows, keepCard, MAX_SHOWS, openShow, showContent, showsLeft, type ShowApi } from './showQueue'
import { syncSummary } from './sync'
import { showApi } from '../data/shows'

let db: FieldDb
afterEach(async () => {
  vi.restoreAllMocks()
  await db?.delete()
})

const who = (participantId = 'p1', collectorId = 'me') => ({ collectorId, participantId })

const draft = (participantId = 'p1'): MeasureDraft => ({
  participantId,
  collectorId: 'me',
  isPractice: true,
  ageGroup: 'adult',
  intimateOk: false,
  weightOk: true,
  weight: { kg: 64.5, source: 'scale', confirmedUnusual: false },
  about: { sex: 'female', ageRange: '25-34', clothing: 'light' },
  entries: {
    height: { code: 'height', unit: 'cm', readingsTyped: ['165.0', '165.2'], skipped: false, skipReason: null, skipNote: null, confirmedUnusual: false, heightMethod: 'steel_tape', hairAddsHeight: false, measuredAt: 'x' },
  },
  finishedAt: '2026-11-30T10:00:00Z',
})

function view(participantId: string, v: 'front' | 'side' | 'back', rowSent: boolean, collectorId = 'me'): QueuedView {
  return {
    key: `${participantId}:${v}`,
    collectorId,
    participantId,
    view: v,
    mask: new Uint8Array([0x89, 1]),
    photo: new Uint8Array([0xff, 2]),
    maskSent: rowSent,
    photoSent: rowSent,
    rowSent,
    width: 10,
    height: 10,
    maskBytes: 2,
    photoBytes: 2,
    bodyPoints: {},
    a4Points: [],
    a4Side: null,
    pitch: null,
    roll: null,
    zoom: 1,
    tool: 't',
    toolVersion: 'v',
    maskMeta: {},
    headOutlineOk: true,
    facesDetected: 0,
    phoneModel: null,
    takenAt: 'x',
  }
}

async function threeViews(participantId = 'p1', rowSent = true) {
  for (const v of ['front', 'side', 'back'] as const) await db.views.put(view(participantId, v, rowSent))
}

function api(over: Partial<ShowApi> = {}) {
  const calls: string[] = []
  const a: ShowApi = {
    setShown: vi.fn(async (p: string, to: number) => void calls.push(`shown:${p}:${to}`)),
    close: vi.fn(async (p: string) => void calls.push(`close:${p}`)),
    ...over,
  }
  return { a, calls }
}

describe('F9d Show the participant: at most twice', () => {
  it('ALLOW: open, open again; the copy of the measurements and the three views are shown', async () => {
    db = new FieldDb('t-show-1')
    await keepCard(db, draft())
    await threeViews()
    expect(await openShow(db, who())).toBe('open')
    expect(await openShow(db, who())).toBe('open')
    const c = await showContent(db, 'p1')
    expect(c!.card!.entries.height!.readingsTyped).toEqual(['165.0', '165.2'])
    expect(c!.card!.weight!.kg).toBe(64.5)
    expect(Object.keys(c!.views).sort()).toEqual(['back', 'front', 'side'])
  })

  it('DENY: a third opening is refused, on this phone and counting the server', async () => {
    db = new FieldDb('t-show-2')
    await openShow(db, who())
    await openShow(db, who())
    expect(await openShow(db, who())).toBe('limit')
    expect((await db.shows.get('p1'))!.shownCount).toBe(MAX_SHOWS)
    // Opened once elsewhere (the server says 1): only one left here.
    expect(await openShow(db, who('p2'), { shownCount: 1, closed: false })).toBe('open')
    expect(await openShow(db, who('p2'), { shownCount: 1, closed: false })).toBe('limit')
    expect(showsLeft(undefined, { shownCount: 2, closed: false })).toBe(0)
  })
})

describe('F9d Close and save', () => {
  it('ALLOW: closes; the copy and the sent views leave the phone at once; nothing can be shown', async () => {
    db = new FieldDb('t-show-3')
    await keepCard(db, draft())
    await threeViews()
    expect(await closeShow(db, who(), '2026-11-30T11:00:00Z', 3)).toBe('closed')
    expect(await db.views.count()).toBe(0)
    expect((await db.shows.get('p1'))!.card).toBeNull()
    expect(await showContent(db, 'p1')).toBeNull()
  })

  it('DENY: after closing: no opening, no second close, the copy is not kept again', async () => {
    db = new FieldDb('t-show-4')
    await threeViews()
    await closeShow(db, who(), 'x', 3)
    expect(await openShow(db, who())).toBe('closed')
    expect(await closeShow(db, who(), 'y', 3)).toBe('already_closed')
    await keepCard(db, draft())
    expect((await db.shows.get('p1'))!.card).toBeNull()
    expect(await openShow(db, who('p3'), { shownCount: 0, closed: true })).toBe('closed')
  })

  it('DENY: closing without front, side and back', async () => {
    db = new FieldDb('t-show-5')
    await db.views.put(view('p1', 'front', false))
    await db.views.put(view('p1', 'side', false))
    expect(await closeShow(db, who(), 'x', 0)).toBe('views_needed')
    // The server already has two (sent earlier, not on this phone): with one waiting here, 3.
    await db.views.clear()
    await db.views.put(view('p1', 'back', false))
    expect(await closeShow(db, who(), 'x', 2)).toBe('closed')
  })

  it('a view not sent yet stays (hidden) until it is sent', async () => {
    db = new FieldDb('t-show-6')
    await db.views.put(view('p1', 'front', true))
    await db.views.put(view('p1', 'side', true))
    await db.views.put(view('p1', 'back', false))
    await closeShow(db, who(), 'x', 2)
    expect((await db.views.toArray()).map((v) => v.view)).toEqual(['back'])
    expect(await showContent(db, 'p1')).toBeNull()
  })
})

describe('F9d sending', () => {
  it('openings one at a time, then the close; then nothing of the participant is left', async () => {
    db = new FieldDb('t-show-7')
    await keepCard(db, draft())
    await threeViews()
    await openShow(db, who())
    await openShow(db, who())
    await closeShow(db, who(), 'x', 3)
    const { a, calls } = api()
    expect(await flushShows(db, 'me', a)).toBe(1)
    expect(calls).toEqual(['shown:p1:1', 'shown:p1:2', 'close:p1'])
    expect(await db.shows.count()).toBe(0)
    expect(await db.views.count()).toBe(0)
    expect((await syncSummary(db, 'me')).shows).toBe(0)
  })

  it('DENY: the close waits for every view to arrive; a failure keeps everything for later', async () => {
    db = new FieldDb('t-show-8')
    await db.views.put(view('p1', 'front', true))
    await db.views.put(view('p1', 'side', true))
    await db.views.put(view('p1', 'back', false))
    await openShow(db, who())
    await closeShow(db, who(), 'x', 2)
    const first = api()
    await flushShows(db, 'me', first.a)
    expect(first.calls).toEqual(['shown:p1:1'])
    expect((await syncSummary(db, 'me')).shows).toBe(1)
    await db.views.update('p1:back', { rowSent: true })
    const fail = vi.fn(async () => {})
    await flushShows(db, 'me', api({ close: vi.fn(async () => Promise.reject(new Error('net'))) }).a, { ok: vi.fn(async () => {}), fail })
    expect(fail).toHaveBeenCalledWith('show', 'p1', expect.any(Error))
    expect(await db.shows.get('p1')).toMatchObject({ closedAt: 'x', sentCount: 1 })
    const last = api()
    await flushShows(db, 'me', last.a)
    expect(last.calls).toEqual(['close:p1'])
    expect(await db.views.count()).toBe(0)
  })

  it("DENY: skipped participants wait; another collector's records are not sent", async () => {
    db = new FieldDb('t-show-9')
    await openShow(db, who('p1'))
    await openShow(db, who('p9', 'other'))
    const { a, calls } = api()
    await flushShows(db, 'me', a, undefined, new Set(['p1']))
    expect(calls).toEqual([])
  })

  it('sent views kept for showing are not counted as waiting', async () => {
    db = new FieldDb('t-show-10')
    await threeViews('p1', true)
    expect((await syncSummary(db, 'me')).photos).toBe(0)
  })
})

describe('F9d calls', () => {
  function client() {
    const calls: { body: unknown; eq: [string, unknown][]; is: [string, unknown][] }[] = []
    const c = {
      from: () => ({
        update: (body: unknown) => {
          const call = { body, eq: [] as [string, unknown][], is: [] as [string, unknown][] }
          calls.push(call)
          const chain = {
            eq: (k: string, v: unknown) => (call.eq.push([k, v]), chain),
            is: (k: string, v: unknown) => (call.is.push([k, v]), chain),
            select: async () => ({ data: [], error: null }),
          }
          return chain
        },
      }),
    }
    return { c: c as unknown as SupabaseClient, calls }
  }

  it('an opening moves the count from to − 1 only; the close only if not closed', async () => {
    const { c, calls } = client()
    await showApi(c).setShown('p1', 2)
    await showApi(c).close('p1', 'x')
    expect(calls[0]).toEqual({ body: { shown_count: 2 }, eq: [['id', 'p1'], ['shown_count', 1]], is: [] })
    expect(calls[1]).toEqual({ body: { closed_at: 'x' }, eq: [['id', 'p1']], is: [['closed_at', null]] })
  })
})
