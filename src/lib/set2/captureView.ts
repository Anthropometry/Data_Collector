/**
 * F9: the only place a view is made (specs/F9-practice-set2.md "What the phone does with the frame";
 * POLICY §10). All in memory, offline:
 * 1. The camera frame (centred 3:4 area, zoomed as on screen) is drawn at full resolution.
 * 2. The pose model finds the people: none or more than one → refused.
 * 3. Crop, then segment: a box around the person is cut from the full-resolution frame and the
 *    outline is made from that box only, then snapped to the real edges with a guided filter, made
 *    pure black and white and cleaned (one person, not touching the frame edge). Front: an arm merged
 *    into the waist → refused.
 * 4. Face fill inside the outline (faceFill.ts). No face area → refused.
 * 5. Only then are files made: the mask PNG and the face-hidden JPEG (fresh from the canvas, no EXIF).
 * 6. Every canvas is emptied. The unblurred frame is never written, stored or sent.
 * The result is registered; the view queue accepts nothing else. Fail closed on any tool error.
 * F10: a photo chosen from the gallery goes through this same path (`upload`): the whole photo is
 * used, and the BodyM checks the camera gets from its live view run here (uploadChecks.ts).
 */
import { frameRect, clampBox, type Box } from '../blur'
import { facesEverywhere, toJpeg, type CameraTools } from '../capture'
import { headBox, type Person } from '../pose'
import { fillFace, NoFaceArea } from './faceFill'
import { bodyPoints, bodySpan, checkBands, tallest, type ViewName } from './framing'
import { SHARP_MIN, sharpness, upright, wrongView } from './uploadChecks'
import { armsApart, binarize, cleanMask, guidedFilter, maskToRgba, resizeSoft, toGrey, topBottom, type MaskProblem } from './mask'

/** The cutting-out tool now (the agreed fallback, spec): MediaPipe pose, crop then segment, guided edge. */
export const MASK_TOOL = 'mediapipe-pose-lite+crop+guided'
export const MASK_TOOL_VERSION = '0.10.35/f9c-1'

export interface SafeView {
  readonly view: ViewName
  readonly mask: Uint8Array
  readonly photo: Uint8Array
  readonly width: number
  readonly height: number
  readonly bodyPoints: Readonly<Record<string, { x: number; y: number }>>
  readonly headTopY: number
  readonly heelY: number
  readonly facesDetected: number
  readonly headOutlineOk: boolean
  readonly tool: string
  readonly toolVersion: string
  /** F10: the in-app camera, or a photo chosen from the gallery. */
  readonly source: 'camera' | 'upload'
  readonly maskMeta: Readonly<{ crop: [number, number, number, number]; frame: [number, number]; ms: { pose: number; mask: number; face: number }; sharpness?: number }>
}

/** F10: a photo from the gallery (whole photo, extra checks). */
export interface CaptureOptions {
  upload?: boolean
}

export type ViewRefusal =
  | 'no_tools'
  | 'tools_failed'
  | 'no_person'
  | 'other_people'
  | MaskProblem
  | 'arms_touching'
  | 'no_head'
  // F10, photos from the gallery only:
  | 'bands'
  | 'too_small_person'
  | 'landscape'
  | 'not_upright'
  | 'wrong_view'
  | 'blurred'

export class ViewRefused extends Error {
  constructor(
    readonly reason: ViewRefusal,
    /** wrong_view: the view the photo looks like. */
    readonly looksLike?: ViewName,
  ) {
    super(`view_refused:${reason}`)
    this.name = 'ViewRefused'
  }
}

const VIEW_WORD: Record<ViewName, string> = { front: 'front', side: 'side', back: 'back' }

const minted = new WeakSet<object>()
/** True only for views made by captureView (face filled, mask clean). */
export function isSafeView(v: unknown): v is SafeView {
  return typeof v === 'object' && v !== null && minted.has(v)
}

export function refusalText(r: ViewRefusal, ctx: { view?: ViewName; looksLike?: ViewName } = {}): string {
  switch (r) {
    case 'no_tools':
    case 'tools_failed':
      return 'The face cover could not run, so nothing was kept. Close the app, open it again and retry.'
    case 'no_person':
    case 'empty':
      return 'Couldn’t find the person. Take again with the whole body in the picture.'
    case 'other_people':
    case 'two_people':
      return 'Someone else is in the picture. Wait until only the participant is there, then take again.'
    case 'edge':
      return 'The body touches the edge of the picture. Step back or zoom out, then take again.'
    case 'arms_touching':
      return 'Ask the person to hold the arms a little away from the body, then take again.'
    case 'no_head':
      return 'Couldn’t find the head; take again.'
    case 'bands':
      return 'The whole body must show, with space above the head and below the feet.'
    case 'too_small_person':
      return 'The person is too small in the photo. Take it closer, with the whole body still in.'
    case 'landscape':
    case 'not_upright':
      return 'Hold the phone upright for the photo, with the person standing straight.'
    case 'wrong_view':
      return ctx.looksLike && ctx.view
        ? `This looks like a ${VIEW_WORD[ctx.looksLike]} photo. Choose the ${VIEW_WORD[ctx.view]} photo.`
        : 'This is not the right view. Choose the photo that matches the drawing.'
    case 'blurred':
      return 'The photo is blurred. Choose another, or take it again holding the phone still.'
  }
}

const MAX_SIDE = 1920
const CROP_MAX_SIDE = 1280
const MAX_PHOTO = 4 * 1024 * 1024
const MAX_MASK = 1024 * 1024
const PAD = 0.1

function toPng(c: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    c.toBlob((blob) => (blob ? blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)), reject) : reject(new Error('no_png'))), 'image/png')
  })
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new ViewRefused('tools_failed')
  return { c, ctx }
}
const empty = (c: HTMLCanvasElement) => {
  c.getContext('2d')?.clearRect(0, 0, c.width, c.height)
  c.width = 0
  c.height = 0
}

const px = (p: Person, i: number, w: number, h: number) => ({ x: p[i].x * w, y: p[i].y * h })

export async function captureView(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  tools: CameraTools | null,
  zoom: number,
  view: ViewName,
  clock: () => number = () => performance.now(),
  opts: CaptureOptions = {},
): Promise<SafeView> {
  if (!tools) throw new ViewRefused('no_tools')
  const upload = opts.upload === true
  // The camera keeps its centred 3:4 area as on screen; a gallery photo is used whole.
  const f = upload ? { x: 0, y: 0, w: sourceWidth, h: sourceHeight } : frameRect(sourceWidth, sourceHeight, zoom)
  const scale = Math.min(1, MAX_SIDE / Math.max(f.w, f.h))
  const width = Math.round(f.w * scale)
  const height = Math.round(f.h * scale)
  const frame = canvas(width, height)
  const made: HTMLCanvasElement[] = [frame.c]
  try {
    frame.ctx.drawImage(source, f.x, f.y, f.w, f.h, 0, 0, width, height)
    const t0 = clock()

    // 2. Who is in the picture.
    let people: Person[]
    try {
      people = (await tools.pose(frame.c)).people
    } catch {
      throw new ViewRefused('tools_failed')
    }
    if (!people.length) throw new ViewRefused('no_person')
    if (people.length > 1) throw new ViewRefused('other_people')
    const main = tallest(people)
    const span = main && bodySpan(main)
    if (!main || !span) throw new ViewRefused('no_person')
    if (upload) {
      // The camera's live checks, here on the still photo.
      if (height <= width) throw new ViewRefused('landscape')
      const band = checkBands(people)
      if (band === 'head_band' || band === 'feet_band') throw new ViewRefused('bands')
      if (band === 'side_edge') throw new ViewRefused('edge')
      if (band === 'too_small') throw new ViewRefused('too_small_person')
      if (upright(main, width, height) === false) throw new ViewRefused('not_upright')
      const looks = wrongView(view, main, width, height, 0)
      if (looks) throw new ViewRefused('wrong_view', looks)
    }
    const t1 = clock()

    // 3. Crop around the person (with a margin), then segment that crop only.
    const bw = (span.right - span.left) * width
    const bh = (span.bottom - span.top) * height
    const crop: Box = clampBox(
      { x: span.left * width - bw * PAD - bh * 0.05, y: span.top * height - bh * PAD, w: bw * (1 + 2 * PAD) + bh * 0.1, h: bh * (1 + 2 * PAD) },
      width,
      height,
    )
    if (crop.w < 8 || crop.h < 8) throw new ViewRefused('no_person')
    const cs = Math.min(1, CROP_MAX_SIDE / Math.max(crop.w, crop.h))
    const cw = Math.max(1, Math.round(crop.w * cs))
    const ch = Math.max(1, Math.round(crop.h * cs))
    const small = canvas(cw, ch)
    made.push(small.c)
    small.ctx.drawImage(frame.c, crop.x, crop.y, crop.w, crop.h, 0, 0, cw, ch)
    let cropResult
    try {
      cropResult = await tools.pose(small.c)
    } catch {
      throw new ViewRefused('tools_failed')
    }
    const cropMain = tallest(cropResult.people)
    const soft = cropMain ? cropResult.masks[cropResult.people.indexOf(cropMain)] : null
    if (!soft) throw new ViewRefused('no_person')

    // Snap the outline to the real edges at full resolution (inside the crop), then pure black/white.
    const pix = frame.ctx.getImageData(crop.x, crop.y, crop.w, crop.h)
    const up = resizeSoft(soft.data, soft.width, soft.height, crop.w, crop.h)
    const grey = toGrey(pix.data, crop.w * crop.h)
    const r = Math.max(2, Math.round(crop.h / 250))
    const refined = guidedFilter(grey, up, crop.w, crop.h, r, 1e-3)
    const cropBin = binarize(refined)
    const sharp = upload ? sharpness(grey, crop.w, crop.h, cropBin) : undefined
    if (sharp !== undefined && sharp < SHARP_MIN) throw new ViewRefused('blurred')
    const full = new Uint8Array(width * height)
    for (let y = 0; y < crop.h; y++) full.set(cropBin.subarray(y * crop.w, (y + 1) * crop.w), (crop.y + y) * width + crop.x)
    const cleaned = cleanMask(full, width, height)
    if (cleaned.problem) throw new ViewRefused(cleaned.problem)
    const mask = cleaned.mask
    if (view === 'front') {
      const hip = { x: ((main[23].x + main[24].x) / 2) * width, y: ((main[23].y + main[24].y) / 2) * height }
      const apart = armsApart(mask, width, height, {
        hipMid: hip,
        left: { elbow: px(main, 13, width, height), wrist: px(main, 15, width, height) },
        right: { elbow: px(main, 14, width, height), wrist: px(main, 16, width, height) },
      })
      if (apart === false) throw new ViewRefused('arms_touching')
    }
    const t2 = clock()

    // 4. Face fill inside the outline (detector boxes anywhere + the head box from the body points).
    let faces: Box[]
    try {
      faces = await facesEverywhere(frame.c, tools.faces)
    } catch {
      throw new ViewRefused('tools_failed')
    }
    if (upload) {
      const looks = wrongView(view, main, width, height, faces.length)
      if (looks) throw new ViewRefused('wrong_view', looks)
    }
    const img = frame.ctx.getImageData(0, 0, width, height)
    let fill
    try {
      fill = fillFace(img, mask, faces, headBox(main, width, height))
    } catch (e) {
      if (e instanceof NoFaceArea) throw new ViewRefused('no_head')
      throw new ViewRefused('tools_failed')
    }
    frame.ctx.putImageData(img, 0, 0)
    const t3 = clock()

    // 5. Files, only now.
    let photo = await toJpeg(frame.c, 0.9)
    for (const q of [0.8, 0.7, 0.55]) {
      if (photo.length <= MAX_PHOTO) break
      photo = await toJpeg(frame.c, q)
    }
    if (photo.length > MAX_PHOTO) throw new ViewRefused('tools_failed')
    const m = canvas(width, height)
    made.push(m.c)
    const out = m.ctx.createImageData(width, height)
    out.data.set(maskToRgba(mask))
    m.ctx.putImageData(out, 0, 0)
    const png = await toPng(m.c)
    if (png.length > MAX_MASK) throw new ViewRefused('tools_failed')
    const rows = topBottom(mask, width, height)!

    const result: SafeView = Object.freeze({
      view,
      mask: png,
      photo,
      width,
      height,
      bodyPoints: Object.freeze(bodyPoints(main, width, height)),
      headTopY: rows.top,
      heelY: rows.bottom,
      facesDetected: Math.min(20, faces.length),
      headOutlineOk: fill.headOutlineOk,
      tool: MASK_TOOL,
      toolVersion: MASK_TOOL_VERSION,
      source: upload ? 'upload' : 'camera',
      maskMeta: Object.freeze({
        crop: [crop.x, crop.y, crop.w, crop.h] as [number, number, number, number],
        frame: [width, height] as [number, number],
        ms: { pose: Math.round(t1 - t0), mask: Math.round(t2 - t1), face: Math.round(t3 - t2) },
        ...(sharp !== undefined ? { sharpness: Math.round(sharp * 1e7) / 1e7 } : {}),
      }),
    })
    minted.add(result)
    return result
  } finally {
    made.forEach(empty)
  }
}
