/**
 * F9 offline views (IndexedDB, same database as consents and measurements): one per participant and
 * view (front, side, back); a retake replaces it. Only views made by captureView (isSafeView: face
 * filled, mask clean) can be queued: an unblurred frame can never get here.
 * Sending order per view: mask through the Worker, photo through the Worker, then the `views` row.
 * F9d: after the server confirmed all three, the view stays on the phone (`rowSent`, no longer
 * waiting) so the participant can be shown it, until Close and save removes it (src/lib/showQueue.ts).
 * A view of a participant already closed on this phone is removed as soon as it is sent.
 */
import type { FieldDb } from './consentQueue'
import { isSafeView, type SafeView } from './set2/captureView'
import type { ViewName } from './set2/framing'
import type { A4Side, Pt } from './set2/a4'
import { noReport, type Reporter } from './sync'

export interface ViewMeta {
  width: number
  height: number
  maskBytes: number
  photoBytes: number
  bodyPoints: Record<string, { x: number; y: number }>
  a4Points: Pt[]
  a4Side: A4Side | null
  pitch: number | null
  roll: number | null
  /** Null for a photo from the gallery (F10). */
  zoom: number | null
  tool: string
  toolVersion: string
  maskMeta: Record<string, unknown>
  headOutlineOk: boolean
  facesDetected: number
  phoneModel: string | null
  takenAt: string
  /** F10: the in-app camera or the gallery (older rows lack it = camera). */
  source?: 'camera' | 'upload'
  /** F10, gallery only: the photo's date, and whether it was its own or the time it was chosen. */
  photoTakenAt?: string | null
  photoDateSource?: 'file' | 'chosen' | null
}

export interface QueuedView extends ViewMeta {
  /** `${participantId}:${view}` */
  key: string
  collectorId: string
  participantId: string
  view: ViewName
  mask: Uint8Array
  photo: Uint8Array
  maskSent: boolean
  photoSent: boolean
  /** F9d: the server has the row too; kept only for Show the participant (older rows lack it). */
  rowSent?: boolean
}

export interface ViewApi {
  /** PUT a file through the Worker (owner, type and size checked there). Overwrites on retry. */
  upload: (participantId: string, view: ViewName, part: 'mask' | 'photo', bytes: Uint8Array) => Promise<void>
  /** Insert the row, or update it on a retake / retry. */
  saveRow: (participantId: string, view: ViewName, meta: ViewMeta) => Promise<void>
}

export interface ViewShot {
  made: SafeView
  pitch: number | null
  roll: number | null
  /** Null for a photo from the gallery. */
  zoom: number | null
  takenAt: string
  /** F10, gallery only: the photo's date (its own, or the time it was chosen). */
  photoDate?: { at: string; source: 'file' | 'chosen' } | null
  /** The two ends of the A4 sheet's front edge (photo pixels), or none for "No A4 sheet". */
  a4Points: Pt[]
  a4Side: A4Side
}

const round1 = (n: number | null) => (n === null || !Number.isFinite(n) ? null : Math.round(Math.min(90, Math.max(-90, n)) * 10) / 10)

/** Keep a view on the phone, waiting to upload. Refuses anything captureView did not make. */
export async function saveView(db: FieldDb, who: { collectorId: string; participantId: string; phoneModel: string | null }, shot: ViewShot): Promise<void> {
  if (!isSafeView(shot.made)) throw new Error('not_safe_view')
  if (shot.a4Points.length !== 0 && shot.a4Points.length !== 2) throw new Error('a4_points')
  const v = shot.made
  const upload = v.source === 'upload'
  if (upload && !shot.photoDate) throw new Error('photo_date')
  const row: QueuedView = {
    key: `${who.participantId}:${v.view}`,
    collectorId: who.collectorId,
    participantId: who.participantId,
    view: v.view,
    mask: v.mask,
    photo: v.photo,
    maskSent: false,
    photoSent: false,
    width: v.width,
    height: v.height,
    maskBytes: v.mask.length,
    photoBytes: v.photo.length,
    bodyPoints: { ...v.bodyPoints },
    a4Points: shot.a4Points.map((p) => ({ x: p.x, y: p.y })),
    a4Side: shot.a4Points.length === 2 ? shot.a4Side : null,
    pitch: round1(shot.pitch),
    roll: round1(shot.roll),
    zoom: upload || shot.zoom === null ? null : Math.round(Math.min(4, Math.max(1, shot.zoom)) * 10) / 10,
    tool: v.tool,
    toolVersion: v.toolVersion,
    maskMeta: JSON.parse(JSON.stringify(v.maskMeta)) as Record<string, unknown>,
    headOutlineOk: v.headOutlineOk,
    facesDetected: v.facesDetected,
    phoneModel: who.phoneModel ? who.phoneModel.slice(0, 80) : null,
    takenAt: shot.takenAt,
    source: upload ? 'upload' : 'camera',
    photoTakenAt: upload ? shot.photoDate!.at : null,
    photoDateSource: upload ? shot.photoDate!.source : null,
  }
  await db.views.put(row)
}

/** Which views of a participant are on this phone, sent or not (for the screens). */
export async function viewsOnPhone(db: FieldDb, participantId: string): Promise<ViewName[]> {
  return (await db.views.where('participantId').equals(participantId).toArray()).map((r) => r.view)
}

const meta = (r: QueuedView): ViewMeta => ({
  width: r.width,
  height: r.height,
  maskBytes: r.maskBytes,
  photoBytes: r.photoBytes,
  bodyPoints: r.bodyPoints,
  a4Points: r.a4Points,
  a4Side: r.a4Side,
  pitch: r.pitch,
  roll: r.roll,
  zoom: r.zoom,
  tool: r.tool,
  toolVersion: r.toolVersion,
  maskMeta: r.maskMeta,
  headOutlineOk: r.headOutlineOk,
  facesDetected: r.facesDetected,
  phoneModel: r.phoneModel,
  takenAt: r.takenAt,
  source: r.source ?? 'camera',
  photoTakenAt: r.photoTakenAt ?? null,
  photoDateSource: r.photoDateSource ?? null,
})

/** Marks a step done only if the view wasn't retaken meanwhile (same takenAt). */
async function mark(db: FieldDb, r: QueuedView, change: Partial<QueuedView> | 'delete') {
  await db.transaction('rw', db.views, async () => {
    const now = await db.views.get(r.key)
    if (!now || now.takenAt !== r.takenAt) return
    if (change === 'delete') await db.views.delete(r.key)
    else await db.views.update(r.key, change)
  })
}

/**
 * Send this collector's waiting views. A failure for one participant (for example measurements not
 * arrived yet) skips that participant's other views only.
 */
export async function flushViews(db: FieldDb, collectorId: string, api: ViewApi, report: Reporter = noReport, skip: ReadonlySet<string> = new Set()): Promise<number> {
  let sent = 0
  const failed = new Set<string>(skip)
  const okFor = new Set<string>()
  for (const r of await db.views.where('collectorId').equals(collectorId).toArray()) {
    if (failed.has(r.participantId) || r.rowSent) continue
    try {
      if (!r.maskSent) {
        await api.upload(r.participantId, r.view, 'mask', r.mask)
        await mark(db, r, { maskSent: true })
      }
      if (!r.photoSent) {
        await api.upload(r.participantId, r.view, 'photo', r.photo)
        await mark(db, r, { photoSent: true })
      }
      await api.saveRow(r.participantId, r.view, meta(r))
      const closed = !!(await db.shows?.get(r.participantId))?.closedAt
      await mark(db, r, closed ? 'delete' : { rowSent: true })
      okFor.add(r.participantId)
      sent++
    } catch (e) {
      failed.add(r.participantId)
      await report.fail('photo', r.participantId, e)
    }
  }
  for (const id of okFor) if (!failed.has(id)) await report.ok('photo', id)
  return sent
}
