/** F9 A4: scale from the two tapped ends, height cross-check at 3 cm, No A4 sheet. */
import { describe, expect, it } from 'vitest'
import { A4_SIDE_FOR_VIEW, heightDiffers, heightFromA4, pxPerCm, tapToPhoto } from './a4'

describe('F9 A4 scale and height cross-check', () => {
  it('long edge 29.7 cm: 297 px apart → 10 px per cm; 1700 px tall → 170.0 cm', () => {
    const pts = [{ x: 400, y: 1600 }, { x: 697, y: 1600 }]
    expect(pxPerCm(pts, 'long')).toBeCloseTo(10)
    expect(heightFromA4(0, 1699, pts, 'long')).toBe(170)
    expect(pxPerCm([{ x: 0, y: 0 }, { x: 210, y: 0 }], 'short')).toBeCloseTo(10)
  })

  it('warns only above 3 cm; nothing to compare → no warning', () => {
    expect(heightDiffers(170, 167.5)).toBe(false)
    expect(heightDiffers(170, 166.9)).toBe(true)
    expect(heightDiffers(null, 170)).toBe(false)
    expect(heightDiffers(170, null)).toBe(false)
  })

  it('DENY: No A4 sheet, one tap, or taps too close → no scale, so the typed height alone is used', () => {
    expect(heightFromA4(0, 1700, [], 'long')).toBeNull()
    expect(heightFromA4(0, 1700, [{ x: 1, y: 1 }], 'long')).toBeNull()
    expect(pxPerCm([{ x: 1, y: 1 }, { x: 10, y: 1 }], 'long')).toBeNull()
  })

  it('a tap on the shown photo maps to photo pixels and stays inside it; long side in every view', () => {
    expect(tapToPhoto({ x: 150, y: 200 }, 300, 400, 1200, 1600)).toEqual({ x: 600, y: 800 })
    expect(tapToPhoto({ x: -5, y: 500 }, 300, 400, 1200, 1600)).toEqual({ x: 0, y: 1600 })
    expect(Object.values(A4_SIDE_FOR_VIEW)).toEqual(['long', 'long', 'long'])
  })
})
