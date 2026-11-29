/** F10 gallery photo checks: file, size, date, upright, right view, sharpness. */
import { describe, expect, it } from 'vitest'
import { standing } from '../__fixtures__/standing'
import type { Person } from '../pose'
import { checkFile, checkSize, isHeic, MAX_FILE_BYTES, photoDate, sharpness, shoulderRatio, upright, wrongView } from './uploadChecks'

/** The same person with the shoulders `half` apart (fractions): narrow = side-on, wide = front/back. */
const shoulders = (p: Person, half: number): Person => p.map((q, i) => (i === 11 ? { x: 0.5 - half, y: q.y } : i === 12 ? { x: 0.5 + half, y: q.y } : q))

describe('F10 file and size', () => {
  it('ALLOW: JPEG, PNG, WebP and HEIC (iPhone, turned into JPEG)', () => {
    expect(checkFile({ type: 'image/jpeg', name: 'a.jpg', size: 3e6 })).toBeNull()
    expect(checkFile({ type: 'image/png', name: 'a.png', size: 1e6 })).toBeNull()
    expect(checkFile({ type: 'image/heic', name: 'IMG_1.HEIC', size: 2e6 })).toBeNull()
    expect(checkFile({ type: '', name: 'IMG_2.heic', size: 2e6 })).toBeNull()
    expect(isHeic({ type: 'image/heif', name: 'x' })).toBe(true)
  })

  it('DENY: a video, a document, a file over 25 MB', () => {
    expect(checkFile({ type: 'video/mp4', name: 'a.mp4', size: 1e6 })).toBe('not_image')
    expect(checkFile({ type: 'application/pdf', name: 'a.pdf', size: 1e5 })).toBe('not_image')
    expect(checkFile({ type: 'image/jpeg', name: 'a.jpg', size: MAX_FILE_BYTES + 1 })).toBe('file_too_big')
  })

  it('a WhatsApp-sized photo passes; smaller is refused', () => {
    expect(checkSize(1200, 1600)).toBeNull()
    expect(checkSize(540, 960)).toBeNull()
    expect(checkSize(480, 640)).toBe('too_small')
    expect(checkSize(1600, 500)).toBe('too_small')
  })
})

describe('F10 photo date (this visit)', () => {
  const consent = '2026-11-29T10:00:00Z'
  const now = Date.parse('2026-11-29T10:30:00Z')

  it('ALLOW: its own date after the consent', () => {
    expect(photoDate(Date.parse('2026-11-29T10:20:00Z'), now, consent)).toEqual({ at: '2026-11-29T10:20:00.000Z', source: 'file' })
  })

  it('no date (as after WhatsApp): the time it is chosen is used', () => {
    expect(photoDate(undefined, now, consent)).toEqual({ at: '2026-11-29T10:30:00.000Z', source: 'chosen' })
    expect(photoDate(0, now, consent)).toMatchObject({ source: 'chosen' })
  })

  it('DENY: taken before the consent, or in the future (5 minutes slack)', () => {
    expect(photoDate(Date.parse('2026-11-29T09:00:00Z'), now, consent)).toBe('before_consent')
    expect(photoDate(Date.parse('2026-11-29T09:57:00Z'), now, consent)).toMatchObject({ source: 'file' })
    expect(photoDate(Date.parse('2026-11-29T11:00:00Z'), now, consent)).toBe('in_future')
    // Consent time unknown on this phone: only the future is checked here (the server checks the rest).
    expect(photoDate(Date.parse('2026-11-20T09:00:00Z'), now, null)).toMatchObject({ source: 'file' })
  })
})

describe('F10 upright and right view', () => {
  it('upright within 10°; leaning or upside down refused', () => {
    expect(upright(standing(), 300, 400)).toBe(true)
    const leaning = standing().map((q, i) => (i === 27 || i === 28 ? { x: q.x + 0.25, y: q.y } : q))
    expect(upright(leaning, 300, 400)).toBe(false)
    const flipped = standing().map((q) => ({ x: q.x, y: 1 - q.y }))
    expect(upright(flipped, 300, 400)).toBe(false)
    expect(upright(standing().map(() => ({ x: NaN, y: NaN })), 300, 400)).toBeNull()
  })

  it('ALLOW: front and back with wide shoulders; side with narrow ones', () => {
    expect(wrongView('front', shoulders(standing(), 0.12), 300, 400, 1)).toBeNull()
    expect(wrongView('back', shoulders(standing(), 0.12), 300, 400, 0)).toBeNull()
    expect(wrongView('side', shoulders(standing(), 0.02), 300, 400, 0)).toBeNull()
    expect(shoulderRatio(shoulders(standing(), 0.12), 300, 400)).toBeGreaterThan(0.5)
  })

  it('DENY: a side photo for front or back; a front or back photo for side; a face on a back photo', () => {
    expect(wrongView('front', shoulders(standing(), 0.02), 300, 400, 1)).toBe('side')
    expect(wrongView('back', shoulders(standing(), 0.02), 300, 400, 0)).toBe('side')
    expect(wrongView('side', shoulders(standing(), 0.12), 300, 400, 1)).toBe('front')
    expect(wrongView('side', shoulders(standing(), 0.12), 300, 400, 0)).toBe('back')
    expect(wrongView('back', shoulders(standing(), 0.12), 300, 400, 1)).toBe('front')
  })
})

describe('F10 sharpness', () => {
  it('a flat (blurred) picture scores 0; a detailed one more; only inside the outline counts', () => {
    const w = 20
    const h = 20
    const inside = new Uint8Array(w * h).fill(1)
    const flat = new Float32Array(w * h).fill(0.5)
    const sharp = Float32Array.from({ length: w * h }, (_, i) => ((i % w) + Math.floor(i / w)) % 2)
    expect(sharpness(flat, w, h, inside)).toBe(0)
    expect(sharpness(sharp, w, h, inside)).toBeGreaterThan(1)
    expect(sharpness(sharp, w, h, new Uint8Array(w * h))).toBe(0)
  })
})
