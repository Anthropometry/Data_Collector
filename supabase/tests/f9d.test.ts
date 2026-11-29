/**
 * F9d Practice Set 2: Close and save locks the record. After closing, the collector can't read or
 * change the measurements or views, or change the participant; admins still can.
 * In-memory PGlite only; no real data.
 */
import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDb, runAs, seed } from './helpers'

const A = '00000000-0000-4000-8000-00000000000a'
const ADMIN = '00000000-0000-4000-8000-0000000000ad'
let db: PGlite

const as = <T = Record<string, unknown>>(who: string, sql: string, params: unknown[] = []) => runAs<T>(db, who, sql, params)

beforeEach(async () => {
  db = await createDb()
  await seed(
    db,
    `insert into auth.users (id) values ('${A}'), ('${ADMIN}');
     insert into public.collectors (id, phone, role, status, display_name) values
       ('${A}', '+233241111111', 'collector', 'approved', 'Ama'),
       ('${ADMIN}', '+233243333333', 'admin', 'approved', 'Lead')`,
  )
})

/** A consented, measured adult with a height and three views, set straight in the tables. */
async function ready() {
  const id = crypto.randomUUID()
  await db.query(`set session_replication_role = replica`)
  await db.query(
    `insert into public.participants (id, collector_id, is_practice, age_group, status, sex, age_range, clothing, measurements_done_at)
     values ($1, $2, true, 'adult', 'draft', 'female', '25-34', 'light', now())`,
    [id, A],
  )
  await db.query(
    `insert into public.consents (participant_id, collector_id, participant_name, language, consent_version, agreed_data, agreed_photos, signed_at)
     values ($1, $2, 'Practice Person', 'en', 'practice', true, true, now())`,
    [id, A],
  )
  await db.query(
    `insert into public.measurements (participant_id, collector_id, code, unit, readings_typed, readings_cm, value_cm, height_method)
     values ($1, $2, 'height', 'cm', array['165.0', '165.0'], array[165.0, 165.0], 165.0, 'steel_tape')`,
    [id, A],
  )
  for (const v of ['front', 'side', 'back'])
    await db.query(
      `insert into public.views (participant_id, collector_id, view, width, height, mask_bytes, photo_bytes, body_points, a4_points, tool, tool_version, head_outline_ok, faces_detected, taken_at)
       values ($1, $2, $3, 1200, 1600, 20000, 300000, '{}'::jsonb, '[]'::jsonb, 'mediapipe-pose-lite', '0.10.35', true, 0, now())`,
      [id, A, v],
    )
  await db.query(`set session_replication_role = origin`)
  return id
}

const close = (p: string) => as(A, `update public.participants set closed_at = now() where id = $1`, [p])

describe('F9d before Close and save', () => {
  it('ALLOW: the collector reads and changes their own measurements and views', async () => {
    const p = await ready()
    expect((await as(A, `select code from public.measurements where participant_id = $1`, [p])).rows).toHaveLength(1)
    expect((await as(A, `select view from public.views where participant_id = $1`, [p])).rows).toHaveLength(3)
    await as(A, `update public.participants set clothing = 'medium' where id = $1`, [p])
  })
})

describe('F9d after Close and save', () => {
  it('DENY: the collector can no longer read the measurements or views', async () => {
    const p = await ready()
    await close(p)
    expect((await as(A, `select code from public.measurements where participant_id = $1`, [p])).rows).toHaveLength(0)
    expect((await as(A, `select view from public.views where participant_id = $1`, [p])).rows).toHaveLength(0)
  })

  it('DENY: no new or changed measurement, no change to the participant', async () => {
    const p = await ready()
    await close(p)
    await expect(
      as(A, `insert into public.measurements (participant_id, code, unit, readings_typed) values ($1, 'neck_girth', 'cm', array['34.0'])`, [p]),
    ).rejects.toThrow(/record is closed/)
    await as(A, `update public.measurements set readings_typed = array['150.0', '150.0'] where participant_id = $1`, [p]).catch(() => undefined)
    const { rows } = await db.query<{ value_cm: string }>(`select value_cm::text from public.measurements where participant_id = $1`, [p])
    expect(Number(rows[0].value_cm)).toBe(165)
    await expect(as(A, `update public.participants set clothing = 'heavy' where id = $1`, [p])).rejects.toThrow(/record is closed/)
  })

  it('the participant still shows on the collector list, as closed', async () => {
    const p = await ready()
    await close(p)
    const { rows } = await as<{ closed: boolean; views_done: number }>(A, `select closed, views_done from public.my_participants(true) where id = $1`, [p])
    expect(rows[0]).toEqual({ closed: true, views_done: 3 })
  })

  it('ALLOW: an admin still reads everything (export, withdrawal)', async () => {
    const p = await ready()
    await close(p)
    expect((await as(ADMIN, `select code from public.measurements where participant_id = $1`, [p])).rows).toHaveLength(1)
    expect((await as(ADMIN, `select view from public.views where participant_id = $1`, [p])).rows).toHaveLength(3)
  })
})
