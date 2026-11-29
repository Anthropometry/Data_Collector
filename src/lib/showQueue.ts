/**
 * F9d Show the participant; Close and save (specs/F9-practice-set2.md "Show the participant").
 * Works offline. For each participant the phone keeps (IndexedDB `shows`):
 * - a copy of what the participant is shown (about, measurements, weight), made at Finish, because
 *   measurements leave the phone as soon as they are sent;
 * - how many times it was opened here (at most MAX_SHOWS, counting the server's count too), and how
 *   many of those openings the server knows;
 * - when it was closed (the record goes once the server knows).
 * The three views stay on the phone after sending (viewQueue `rowSent`) until Close and save, so they
 * can be shown. Close and save removes the copy and every sent view at once; views not sent yet stay
 * (hidden) only until they are sent. Once closed, nothing of the participant can be viewed here.
 * Sending: openings one at a time (the database accepts +1 steps only), then the close, only after
 * all three views have arrived (the database refuses a close without them).
 */
import type { FieldDb } from './consentQueue'
import type { About, Entry, MeasureDraft, Weight } from './measureQueue'
import type { Code } from './measurements'
import type { QueuedView } from './viewQueue'
import type { ViewName } from './set2/framing'
import { noReport, type Reporter } from './sync'

export const MAX_SHOWS = 2

export interface ShowCard {
  about: About | null
  entries: Partial<Record<Code, Entry>>
  weight: Weight | null
  intimateOk: boolean
}

export interface ShowRecord {
  participantId: string
  collectorId: string
  card: ShowCard | null
  /** Openings counted on this phone (never below the server's count when last known). */
  shownCount: number
  /** Openings the server has confirmed. */
  sentCount: number
  /** Set by Close and save. The record is removed once the server has the close. */
  closedAt: string | null
}

export interface ShowApi {
  /** Set shown_count to `to` (from to − 1). Already there is fine. */
  setShown: (participantId: string, to: number) => Promise<void>
  /** Set closed_at once. Already closed is fine. */
  close: (participantId: string, at: string) => Promise<void>
}

/** What the server said about this participant (my_participants), when known. */
export interface ServerShow {
  shownCount: number
  closed: boolean
}

const blank = (collectorId: string, participantId: string): ShowRecord => ({
  participantId,
  collectorId,
  card: null,
  shownCount: 0,
  sentCount: 0,
  closedAt: null,
})

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

/** At Finish (and on every later change): keep what the participant will be shown. Not after closing. */
export async function keepCard(db: FieldDb, draft: MeasureDraft): Promise<void> {
  await db.transaction('rw', db.shows, async () => {
    const r = (await db.shows.get(draft.participantId)) ?? blank(draft.collectorId, draft.participantId)
    if (r.closedAt) return
    r.card = { about: copy(draft.about), entries: copy(draft.entries), weight: draft.weight ? copy(draft.weight) : null, intimateOk: draft.intimateOk }
    await db.shows.put(r)
  })
}

export async function loadShow(db: FieldDb, participantId: string): Promise<ShowRecord | undefined> {
  return db.shows.get(participantId)
}

/** Openings left, counting this phone and the server. 0 once closed. */
export function showsLeft(r: ShowRecord | undefined, server?: ServerShow): number {
  if (r?.closedAt || server?.closed) return 0
  return Math.max(0, MAX_SHOWS - Math.max(r?.shownCount ?? 0, server?.shownCount ?? 0))
}

export function isClosedHere(r: ShowRecord | undefined, server?: ServerShow): boolean {
  return !!r?.closedAt || server?.closed === true
}

export type OpenResult = 'open' | 'limit' | 'closed'

/** One opening: counted on the phone at once, sent later. */
export async function openShow(db: FieldDb, who: { collectorId: string; participantId: string }, server?: ServerShow): Promise<OpenResult> {
  return db.transaction('rw', db.shows, async () => {
    const r = (await db.shows.get(who.participantId)) ?? blank(who.collectorId, who.participantId)
    if (isClosedHere(r, server)) return 'closed'
    if (showsLeft(r, server) <= 0) return 'limit'
    const known = server?.shownCount ?? 0
    r.sentCount = Math.max(r.sentCount, known)
    r.shownCount = Math.max(r.shownCount, known) + 1
    await db.shows.put(r)
    return 'open'
  })
}

/** What the Show screen displays: the copy and the three views, or nothing once closed. */
export async function showContent(db: FieldDb, participantId: string): Promise<{ card: ShowCard | null; views: Partial<Record<ViewName, QueuedView>> } | null> {
  const r = await db.shows.get(participantId)
  if (r?.closedAt) return null
  const views: Partial<Record<ViewName, QueuedView>> = {}
  for (const v of await db.views.where('participantId').equals(participantId).toArray()) views[v.view] = v
  return { card: r?.card ?? null, views }
}

export type CloseResult = 'closed' | 'views_needed' | 'already_closed'

/**
 * Close and save. Needs front, side and back (on this phone or already on the server). Removes the
 * copy and every sent view at once; a view not sent yet stays hidden until it is sent.
 */
export async function closeShow(
  db: FieldDb,
  who: { collectorId: string; participantId: string },
  at: string,
  viewsOnServer: number,
  server?: ServerShow,
): Promise<CloseResult> {
  return db.transaction('rw', db.shows, db.views, async () => {
    const r = (await db.shows.get(who.participantId)) ?? blank(who.collectorId, who.participantId)
    if (isClosedHere(r, server)) return 'already_closed'
    const here = await db.views.where('participantId').equals(who.participantId).toArray()
    const waiting = here.filter((v) => !v.rowSent).length
    if (Math.max(here.length, waiting + viewsOnServer) < 3) return 'views_needed'
    r.card = null
    r.closedAt = at
    if (server) r.sentCount = Math.max(r.sentCount, server.shownCount)
    r.shownCount = Math.max(r.shownCount, r.sentCount)
    await db.shows.put(r)
    for (const v of here) if (v.rowSent) await db.views.delete(v.key)
    return 'closed'
  })
}

/** Waiting to send (openings or the close), for the sync summary. */
export function showWaiting(r: ShowRecord): boolean {
  return r.sentCount < r.shownCount || !!r.closedAt
}

/**
 * Send this collector's openings and closes. A participant in `skip` (consent, measurements not
 * arrived) waits. The close waits until every view of that participant has been sent.
 */
export async function flushShows(db: FieldDb, collectorId: string, api: ShowApi, report: Reporter = noReport, skip: ReadonlySet<string> = new Set()): Promise<number> {
  let sent = 0
  for (const r of await db.shows.where('collectorId').equals(collectorId).toArray()) {
    if (skip.has(r.participantId) || !showWaiting(r)) continue
    try {
      for (let to = r.sentCount + 1; to <= r.shownCount; to++) {
        await api.setShown(r.participantId, to)
        await db.shows.update(r.participantId, { sentCount: to })
      }
      if (r.closedAt) {
        const unsent = (await db.views.where('participantId').equals(r.participantId).toArray()).filter((v) => !v.rowSent)
        if (unsent.length > 0) continue
        await api.close(r.participantId, r.closedAt)
        // The server knows: nothing of this participant is kept on the phone any more.
        await db.transaction('rw', db.shows, db.views, async () => {
          await db.shows.delete(r.participantId)
          await db.views.where('participantId').equals(r.participantId).delete()
        })
      }
      sent++
      await report.ok('show', r.participantId)
    } catch (e) {
      await report.fail('show', r.participantId, e)
    }
  }
  return sent
}

/** This collector's show records on the phone (openings and closes the list must count). */
export async function showsOnPhone(db: FieldDb, collectorId: string): Promise<Map<string, ShowRecord>> {
  const out = new Map<string, ShowRecord>()
  for (const r of await db.shows.where('collectorId').equals(collectorId).toArray()) out.set(r.participantId, r)
  return out
}
