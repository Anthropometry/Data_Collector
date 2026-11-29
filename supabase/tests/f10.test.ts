/**
 * F10 Practice Set 2: views from gallery photos. Source, the photo's date (own or chosen) and no zoom
 * for uploads; dates from before the consent or in the future refused; the order rule unchanged.
 * In-memory PGlite only; no real data.
 */
import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDb, runAs, seed } from './helpers'

const A = '00000000-0000-4000-8000-00000000000a'
let db: PGlite
const as = <T = Record<string, unknown>>(who: string, sql: string, params: unknown[] = []) => runAs<T>(db, who, sql, params)

beforeEach(async () => {
  db = await createDb()
  await seed(
    db,
    `insert into auth.users (id) values ('${A}');
     insert into public.collectors (id, phone, role, status, display_name) values ('${A}', '+233241111111', 'collector', 'approved', 'Ama')`,
  )
})

/** A consented adult, started `minutesAgo` minutes ago; measured unless told otherwise. */
async function participant(opts: { measured?: boolean; minutesAgo?: number } = {}) {
  const id = crypto.randomUUID()
  await db.query(`set session_replication_role = replica`)
  await db.query(
    `insert into public.participants (id, collector_id, is_practice, age_group, status, sex, age_range, clothing, measurements_done_at, created_at)
     values ($1, $2, true, 'adult', 'draft', 'female', '25-34', 'light', $3, now() - make_interval(mins => $4))`,
    [id, A, opts.measured === false ? null : new Date().toISOString(), opts.minutesAgo ?? 30],
  )
  await db.query(
    `insert into public.consents (participant_id, collector_id, participant_name, language, consent_version, agreed_data, agreed_photos, signed_at)
     values ($1, $2, 'Practice Person', 'en', 'practice', true, true, now())`,
    [id, A],
  )
  await db.query(`set session_replication_role = origin`)
  return id
}

function addView(p: string, over: Record<string, unknown> = {}) {
  const row: Record<string, unknown> = {
    participant_id: p,
    view: 'front',
    width: 1200,
    height: 1600,
    mask_bytes: 20000,
    photo_bytes: 300000,
    body_points: JSON.stringify({ left_shoulder: { x: 520, y: 380 } }),
    a4_points: '[]',
    zoom: 1.5,
    tool: 'mediapipe-pose-lite+crop+guided',
    tool_version: '0.10.35/f10-1',
    head_outline_ok: true,
    faces_detected: 1,
    taken_at: new Date().toISOString(),
    ...over,
  }
  const cols = Object.keys(row)
  const marks = cols.map((c, i) => (['body_points', 'a4_points'].includes(c) ? `$${i + 1}::jsonb` : `$${i + 1}`)).join(', ')
  return as(A, `insert into public.views (${cols.join(', ')}) values (${marks})`, Object.values(row))
}

const minutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString()
const upload = (over: Record<string, unknown> = {}) => ({ source: 'upload', zoom: null, photo_taken_at: minutes(-10), photo_date_source: 'file', ...over })

describe('F10 views from the gallery: allowed', () => {
  it('ALLOW: a camera view as before (source camera, zoom, no photo date)', async () => {
    const p = await participant()
    await addView(p)
    const { rows } = await as<{ source: string; photo_taken_at: string | null }>(A, `select source, photo_taken_at from public.views where participant_id = $1`, [p])
    expect(rows[0]).toEqual({ source: 'camera', photo_taken_at: null })
  })

  it('ALLOW: a gallery photo with its own date from this visit, no zoom', async () => {
    const p = await participant()
    await addView(p, upload())
    const { rows } = await as<{ source: string; zoom: string | null; photo_date_source: string }>(A, `select source, zoom, photo_date_source from public.views where participant_id = $1`, [p])
    expect(rows[0]).toEqual({ source: 'upload', zoom: null, photo_date_source: 'file' })
  })

  it('ALLOW: a gallery photo without a date gets the time it was chosen', async () => {
    const p = await participant({ minutesAgo: 30 })
    await addView(p, upload({ photo_taken_at: minutes(0), photo_date_source: 'chosen' }))
  })

  it('ALLOW: a retake from the gallery replaces a camera view', async () => {
    const p = await participant()
    await addView(p)
    await as(A, `update public.views set source = 'upload', zoom = null, photo_taken_at = $2, photo_date_source = 'chosen' where participant_id = $1`, [p, minutes(0)])
  })
})

describe('F10 views from the gallery: refused', () => {
  it('DENY: a photo taken before the consent, or dated in the future', async () => {
    const p = await participant({ minutesAgo: 30 })
    await expect(addView(p, upload({ photo_taken_at: minutes(-120) }))).rejects.toThrow(/before the consent/)
    await expect(addView(p, upload({ photo_taken_at: minutes(60) }))).rejects.toThrow(/in the future/)
    await expect(addView(p, upload({ photo_taken_at: minutes(60), photo_date_source: 'chosen' }))).rejects.toThrow(/in the future/)
  })

  it('DENY: an upload without its date, a camera view with one, a camera view without zoom, an unknown source', async () => {
    const p = await participant()
    await expect(addView(p, upload({ photo_taken_at: null }))).rejects.toThrow(/views_source_fields/)
    await expect(addView(p, upload({ photo_date_source: null }))).rejects.toThrow(/views_source_fields/)
    await expect(addView(p, { photo_taken_at: minutes(-1), photo_date_source: 'file' })).rejects.toThrow(/views_source_fields/)
    await expect(addView(p, { zoom: null })).rejects.toThrow(/views_source_fields/)
    await expect(addView(p, upload({ source: 'whatsapp' }))).rejects.toThrow(/check/)
    await expect(addView(p, upload({ photo_date_source: 'guess' }))).rejects.toThrow(/check/)
  })

  it('DENY: the order is unchanged: no view, from the gallery either, before the measurements', async () => {
    const p = await participant({ measured: false })
    await expect(addView(p, upload())).rejects.toThrow(/finish the measurements first/)
  })
})
