/**
 * F10: a photo chosen from the gallery → a SafeView, through the same captureView path as the camera
 * (specs/F10-photo-upload.md). All on the phone, offline:
 * 1. File type and size; the photo's date (its own, or the time it is chosen when it has none).
 * 2. Opened with its orientation applied; HEIC (iPhone) is turned into JPEG first where the browser
 *    can't open it. Too small → refused.
 * 3. captureView with the gallery checks (whole photo, bands, upright, right view, sharp).
 * The opened picture is closed at the end whatever happens; the original file is never kept or sent.
 */
import type { CameraTools } from '../capture'
import { captureView, type SafeView } from './captureView'
import type { ViewName } from './framing'
import { checkFile, checkSize, isHeic, photoDate, type DateProblem, type FileProblem } from './uploadChecks'

export type PhotoProblem = FileProblem | DateProblem | 'cant_read'

export class PhotoRefused extends Error {
  constructor(readonly reason: PhotoProblem) {
    super(`photo_refused:${reason}`)
    this.name = 'PhotoRefused'
  }
}

export function photoRefusalText(r: PhotoProblem): string {
  switch (r) {
    case 'not_image':
    case 'cant_read':
      return 'This photo could not be opened. Choose a JPEG photo.'
    case 'file_too_big':
      return 'This file is too big. Choose the photo itself, not a video.'
    case 'too_small':
      return 'This photo is too small. Choose the original photo.'
    case 'before_consent':
    case 'in_future':
      return 'Only photos taken during this visit, after consent, can be used.'
  }
}

export interface Opened {
  readonly width: number
  readonly height: number
  close?: () => void
}

export interface PhotoEnv {
  /** Open a picture with its orientation applied (createImageBitmap with imageOrientation 'from-image'). */
  open: (b: Blob) => Promise<Opened & CanvasImageSource>
  /** HEIC/HEIF → JPEG on the phone (only called when `open` can't read a HEIC photo). */
  heicToJpeg: (b: Blob) => Promise<Blob>
}

export interface ChosenFile {
  readonly type: string
  readonly name: string
  readonly size: number
  readonly lastModified?: number
}

/** Open the chosen file (refusing what can't be used). The caller closes it. */
export async function openPhoto(file: ChosenFile & Blob, env: PhotoEnv): Promise<Opened & CanvasImageSource> {
  const problem = checkFile(file)
  if (problem) throw new PhotoRefused(problem)
  let img: Opened & CanvasImageSource
  try {
    img = await env.open(file)
  } catch {
    if (!isHeic(file)) throw new PhotoRefused('cant_read')
    try {
      img = await env.open(await env.heicToJpeg(file))
    } catch {
      throw new PhotoRefused('cant_read')
    }
  }
  if (checkSize(img.width, img.height)) {
    img.close?.()
    throw new PhotoRefused('too_small')
  }
  return img
}

/** A chosen photo → a face-hidden, masked view with the photo's date; or PhotoRefused / ViewRefused. */
export async function viewFromPhoto(
  file: ChosenFile & Blob,
  view: ViewName,
  consentAt: string | null,
  tools: CameraTools | null,
  env: PhotoEnv,
  now: number = Date.now(),
  clock?: () => number,
): Promise<{ made: SafeView; photoDate: { at: string; source: 'file' | 'chosen' } }> {
  const date = photoDate(file.lastModified, now, consentAt)
  if (typeof date === 'string') throw new PhotoRefused(date)
  const img = await openPhoto(file, env)
  try {
    const made = await captureView(img, img.width, img.height, tools, 1, view, clock, { upload: true })
    return { made, photoDate: date }
  } finally {
    img.close?.()
  }
}

let heicLoader: Promise<(o: { blob: Blob; toType: string; quality: number }) => Promise<Blob | Blob[]>> | null = null

/**
 * The browser pieces. The HEIC converter (heic2any, MIT) is served with the camera files
 * (/mediapipe/heic2any.min.js, saved on the phone with them) and loaded only when needed.
 */
export const browserPhotoEnv: PhotoEnv = {
  open: (b) => createImageBitmap(b, { imageOrientation: 'from-image' }),
  async heicToJpeg(b) {
    heicLoader ??= new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = '/mediapipe/heic2any.min.js'
      s.async = true
      s.onload = () => {
        const f = (window as unknown as { heic2any?: (o: { blob: Blob; toType: string; quality: number }) => Promise<Blob | Blob[]> }).heic2any
        if (f) resolve(f)
        else reject(new Error('no_heic'))
      }
      s.onerror = () => reject(new Error('no_heic'))
      document.head.appendChild(s)
    })
    let convert
    try {
      convert = await heicLoader
    } catch (e) {
      heicLoader = null
      throw e
    }
    const out = await convert({ blob: b, toType: 'image/jpeg', quality: 0.92 })
    return Array.isArray(out) ? out[0] : out
  },
}
