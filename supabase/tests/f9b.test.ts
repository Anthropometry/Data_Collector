/**
 * F9b Practice Set 2: views (mask + face-hidden photo records), adults only, Show the participant
 * and Close and save. In-memory PGlite only; no real data.
 */
import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDb, runAs, seed } from './helpers'

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'
const ADMIN = '00000000-0000-4000-8000-0000000000ad'
const PENDING = '00000000-0000-4000-8000-0000000000cc'
let db: PGlite

const as = <T = Record<string, unknown>>(who: string, sql: string, params: unknown[] = []) =>
  runAs<T>(db, who, sql, params)

/** An adult practice participant: consented unless told otherwise; measurements finished on request. */
async function participant(who: string, opts: { measured?: boolean; consent?: boolean } = {}) {
  const id = crypto.randomUUID()
  await as(who, `insert into public.participants (id, collector_id, is_practice, age_group) values ($1, $2, true, 'adult')`, [id, who])
  if (opts.consent !== false) {
    await as(
      who,
      `insert into public.consents (participant_id, participant_name, language, consent_version, agreed_data, agreed_photos, signed_at)
       values ($1, 'Practice Person', 'en', 'practice', true, true, now())`,
      [id],
    )
  }
  if (opts.measured) {
    await db.query(`alter table public.participants disable trigger participants_guard_measuring`)
    await db.query(`update public.participants set measurements_done_at = now() where id = $1`, [id])
    await db.query(`alter table public.participants enable trigger participants_guard_measuring`)
  }
  return id
}

const POINTS = {
  left_shoulder: { x: 520, y: 380 },
  right_shoulder: { x: 680, y: 380 },
  left_hip: { x: 540, y: 820 },
  right_hip: { x: 660, y: 820 },
  left_ankle: { x: 550, y: 1500 },
  right_ankle: { x: 650, y: 1500 },
}

function viewRow(participantId: string, view: string, over: Record<string, unknown> = {}) {
  return {
    participant_id: participantId,
    view,
    width: 1200,
    height: 1600,
    mask_bytes: 24000,
    photo_bytes: 380000,
    body_points: JSON.stringify(POINTS),
    a4_points: JSON.stringify([{ x: 480, y: 1560 }, { x: 720, y: 1562 }]),
    a4_side: 'long',
    pitch: 3.5,
    roll: -1.2,
    zoom: 1.5,
    tool: 'mediapipe-pose-heavy',
    tool_version: '0.10.35',
    mask_meta: JSON.stringify({ crop: [300, 60, 900, 1580], ms: 840 }),
    head_outline_ok: true,
    faces_detected: 1,
    phone_model: 'TECNO KI5',
    taken_at: new Date().toISOString(),
    ...over,
  }
}

function addView(who: string, participantId: string, view: string, over: Record<string, unknown> = {}) {
  const row = viewRow(participantId, view, over)
  const cols = Object.keys(row)
  const marks = cols.map((c, i) => (['body_points', 'a4_points', 'mask_meta'].includes(c) ? `$${i + 1}::jsonb` : `$${i + 1}`)).join(', ')
  return as(who, `insert into public.views (${cols.join(', ')}) values (${marks})`, Object.values(row))
}

async function threeViews(who: string, p: string) {
  for (const v of ['front', 'side', 'back']) await addView(who, p, v)
}

beforeEach(async () => {
  db = await createDb()
  await seed(
    db,
    `insert into auth.users (id) values ('${A}'), ('${B}'), ('${ADMIN}'), ('${PENDING}');
     insert into public.collectors (id, phone, role, status, display_name) values
       ('${A}', '+233241111111', 'collector', 'approved', 'Ama'),
       ('${B}', '+233242222222', 'collector', 'approved', 'Kofi'),
       ('${ADMIN}', '+233243333333', 'admin', 'approved', 'Lead'),
       ('${PENDING}', '+233244444444', 'collector', 'pending', 'New')`,
  )
})

describe('F9b adults only', () => {
  it('DENY: a new under-18 participant is refused by the database', async () => {
    await expect(
      as(A, `insert into public.participants (id, collector_id, is_practice, age_group) values ($1, $2, true, 'child')`, [crypto.randomUUID(), A]),
    ).rejects.toThrow(/adults only/)
  })

  it('ALLOW: an adult participant', async () => {
    const p = await participant(A)
    const { rows } = await as<{ age_group: string }>(A, `select age_group from public.participants where id = $1`, [p])
    expect(rows[0].age_group).toBe('adult')
  })
})

describe('F9b views: allowed', () => {
  it('ALLOW: front, side and back for a consented, measured adult; collector set by the database', async () => {
    const p = await participant(A, { measured: true })
    await threeViews(A, p)
    const { rows } = await as<{ view: string; collector_id: string; a4_side: string }>(A, `select view, collector_id, a4_side from public.views where participant_id = $1 order by view`, [p])
    expect(rows.map((r) => r.view)).toEqual(['back', 'front', 'side'])
    expect(rows.every((r) => r.collector_id === A && r.a4_side === 'long')).toBe(true)
  })

  it('ALLOW: No A4 sheet saves the view with empty A4 points and no side', async () => {
    const p = await participant(A, { measured: true })
    await addView(A, p, 'front', { a4_points: '[]', a4_side: null })
    const { rows } = await as<{ a4_points: unknown[] }>(A, `select a4_points from public.views where participant_id = $1`, [p])
    expect(rows[0].a4_points).toEqual([])
  })

  it('ALLOW: head outline not intact is stored as false (privacy won over outline)', async () => {
    const p = await participant(A, { measured: true })
    await addView(A, p, 'side', { head_outline_ok: false })
    const { rows } = await as<{ head_outline_ok: boolean }>(A, `select head_outline_ok from public.views where participant_id = $1`, [p])
    expect(rows[0].head_outline_ok).toBe(false)
  })

  it('ALLOW: a retake updates the same view (one row per view)', async () => {
    const p = await participant(A, { measured: true })
    await addView(A, p, 'front')
    await as(A, `update public.views set zoom = 2, mask_bytes = 30000 where participant_id = $1 and view = 'front'`, [p])
    const { rows } = await as<{ n: number }>(A, `select count(*)::int as n from public.views where participant_id = $1`, [p])
    expect(rows[0].n).toBe(1)
    await expect(addView(A, p, 'front')).rejects.toThrow(/duplicate key|views_participant_id_view_key/)
  })

  it('ALLOW: the admin reads every view; my list counts views', async () => {
    const p = await participant(A, { measured: true })
    await addView(A, p, 'front')
    const admin = await as<{ n: number }>(ADMIN, `select count(*)::int as n from public.views`)
    expect(admin.rows[0].n).toBe(1)
    const mine = await as<{ views_done: number; shown_count: number; closed: boolean }>(A, `select views_done, shown_count, closed from public.my_participants(true) where id = $1`, [p])
    expect(mine.rows[0]).toEqual({ views_done: 1, shown_count: 0, closed: false })
  })
})

describe('F9b views: refused', () => {
  it('DENY: before consent and before the measurements are finished', async () => {
    const noConsent = await participant(A, { consent: false, measured: true })
    await expect(addView(A, noConsent, 'front')).rejects.toThrow(/no consent/)
    const notMeasured = await participant(A)
    await expect(addView(A, notMeasured, 'front')).rejects.toThrow(/finish the measurements first/)
  })

  it("DENY: another collector's participant, a pending collector, anon", async () => {
    const p = await participant(A, { measured: true })
    await expect(addView(B, p, 'front')).rejects.toThrow(/row-level security/)
    await expect(addView(PENDING, p, 'front')).rejects.toThrow(/row-level security/)
    await expect(addView('anon', p, 'front')).rejects.toThrow(/permission denied/)
  })

  it("DENY: another collector can't read or change my views", async () => {
    const p = await participant(A, { measured: true })
    await addView(A, p, 'front')
    const seen = await as<{ n: number }>(B, `select count(*)::int as n from public.views`)
    expect(seen.rows[0].n).toBe(0)
    const changed = await as(B, `update public.views set zoom = 3 where participant_id = $1 returning id`, [p])
    expect(changed.rows).toHaveLength(0)
  })

  it('DENY: a fourth view name', async () => {
    const p = await participant(A, { measured: true })
    await expect(addView(A, p, 'top')).rejects.toThrow(/views_view_check/)
  })

  it('DENY: face points in the body points; unknown names; malformed points', async () => {
    const p = await participant(A, { measured: true })
    for (const bad of [
      { ...POINTS, nose: { x: 600, y: 120 } },
      { ...POINTS, left_eye: { x: 590, y: 110 } },
      { ...POINTS, left_ear: { x: 570, y: 120 } },
      { left_shoulder: { x: 'a', y: 1 } },
      { left_shoulder: { x: 1, y: 2, z: 3 } },
      { left_shoulder: [1, 2] },
    ]) {
      await expect(addView(A, p, 'front', { body_points: JSON.stringify(bad) })).rejects.toThrow(/body_points/)
    }
    await expect(addView(A, p, 'front', { body_points: '[]' })).rejects.toThrow(/body_points/)
  })

  it('DENY: A4 points that are not none or two, outside the frame, or a side without points', async () => {
    const p = await participant(A, { measured: true })
    await expect(addView(A, p, 'front', { a4_points: JSON.stringify([{ x: 1, y: 2 }]) })).rejects.toThrow(/views_a4/)
    await expect(addView(A, p, 'front', { a4_points: JSON.stringify([{ x: 1, y: 2 }, { x: 5000, y: 2 }]) })).rejects.toThrow(/views_a4_valid/)
    await expect(addView(A, p, 'front', { a4_points: '[]', a4_side: 'long' })).rejects.toThrow(/views_a4_side/)
    await expect(addView(A, p, 'front', { a4_side: null })).rejects.toThrow(/views_a4_side/)
    await expect(addView(A, p, 'front', { a4_side: 'diagonal' })).rejects.toThrow(/a4_side/)
  })

  it('DENY: files too large, tilt and zoom out of range, empty tool name', async () => {
    const p = await participant(A, { measured: true })
    await expect(addView(A, p, 'front', { mask_bytes: 1048577 })).rejects.toThrow(/mask_bytes/)
    await expect(addView(A, p, 'front', { photo_bytes: 4194305 })).rejects.toThrow(/photo_bytes/)
    await expect(addView(A, p, 'front', { pitch: 95 })).rejects.toThrow(/pitch/)
    await expect(addView(A, p, 'front', { zoom: 5 })).rejects.toThrow(/zoom/)
    await expect(addView(A, p, 'front', { tool: '' })).rejects.toThrow(/tool/)
    await expect(addView(A, p, 'front', { mask_meta: JSON.stringify({ big: 'x'.repeat(1200) }) })).rejects.toThrow(/mask_meta/)
  })

  it('DENY: a view of a child (old row from before the adults-only rule)', async () => {
    const id = crypto.randomUUID()
    // Stand-in for a row made before this migration (seeded with triggers off).
    await seed(
      db,
      `insert into public.participants (id, collector_id, is_practice, age_group, measurements_done_at) values ('${id}', '${A}', true, 'child', now());
       insert into public.consents (participant_id, collector_id, participant_name, guardian_name, language, consent_version, agreed_data, agreed_photos, child_assent, signed_at)
         values ('${id}', '${A}', 'Child', 'Guardian', 'en', 'practice', true, true, true, now())`,
    )
    await expect(addView(A, id, 'front')).rejects.toThrow(/adults only/)
  })

  it('DENY: participant and view never change on a retake', async () => {
    const p = await participant(A, { measured: true })
    await addView(A, p, 'front')
    await expect(as(A, `update public.views set view = 'side' where participant_id = $1`, [p])).rejects.toThrow(/permission denied/)
  })
})

describe('F9b Show the participant and Close and save', () => {
  it('ALLOW: opened once, twice, then closed with all three views', async () => {
    const p = await participant(A, { measured: true })
    await threeViews(A, p)
    await as(A, `update public.participants set shown_count = 1 where id = $1`, [p])
    await as(A, `update public.participants set shown_count = 2 where id = $1`, [p])
    await as(A, `update public.participants set closed_at = now() where id = $1`, [p])
    const { rows } = await as<{ shown_count: number; closed: boolean }>(A, `select shown_count, closed from public.my_participants(true) where id = $1`, [p])
    expect(rows[0]).toEqual({ shown_count: 2, closed: true })
  })

  it('DENY: a third opening, skipping a count, or counting down', async () => {
    const p = await participant(A, { measured: true })
    await expect(as(A, `update public.participants set shown_count = 2 where id = $1`, [p])).rejects.toThrow(/one opening at a time/)
    await as(A, `update public.participants set shown_count = 1 where id = $1`, [p])
    await expect(as(A, `update public.participants set shown_count = 0 where id = $1`, [p])).rejects.toThrow(/never goes down/)
    await as(A, `update public.participants set shown_count = 2 where id = $1`, [p])
    await expect(as(A, `update public.participants set shown_count = 3 where id = $1`, [p])).rejects.toThrow(/shown_count/)
  })

  it('DENY: closing without front, side and back', async () => {
    const p = await participant(A, { measured: true })
    await addView(A, p, 'front')
    await addView(A, p, 'side')
    await expect(as(A, `update public.participants set closed_at = now() where id = $1`, [p])).rejects.toThrow(/front, side and back are needed/)
  })

  it('DENY: after Close and save: no more openings, no reopening, no retake', async () => {
    const p = await participant(A, { measured: true })
    await threeViews(A, p)
    await as(A, `update public.participants set closed_at = now() where id = $1`, [p])
    await expect(as(A, `update public.participants set shown_count = 1 where id = $1`, [p])).rejects.toThrow(/record is closed/)
    await expect(as(A, `update public.participants set closed_at = null where id = $1`, [p])).rejects.toThrow(/already closed/)
    // F9d: once closed the collector can't even see the views, so a retake changes nothing.
    await as(A, `update public.views set zoom = 2 where participant_id = $1 and view = 'front'`, [p]).catch(() => undefined)
    const { rows } = await db.query<{ zoom: string }>(`select zoom::text from public.views where participant_id = $1 and view = 'front'`, [p])
    expect(Number(rows[0].zoom)).toBe(1.5)
  })

  it("DENY: another collector can't open or close my participant", async () => {
    const p = await participant(A, { measured: true })
    await threeViews(A, p)
    const opened = await as(B, `update public.participants set shown_count = 1 where id = $1 returning id`, [p])
    expect(opened.rows).toHaveLength(0)
    const closed = await as(B, `update public.participants set closed_at = now() where id = $1 returning id`, [p])
    expect(closed.rows).toHaveLength(0)
  })

  it('withdrawing or deleting the participant removes their views too', async () => {
    const p = await participant(A, { measured: true })
    await addView(A, p, 'front')
    await db.query(`delete from public.participants where id = $1`, [p])
    const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from public.views`)
    expect(rows[0].n).toBe(0)
  })
})
