/** F9 live framing: bands, one person, stillness, shutter, soft tilt, body points without the face. */
import { describe, expect, it } from 'vitest'
import { standing } from '../__fixtures__/standing'
import { armsAway, bodyPoints, bodySpan, checkBands, createShutter, liveHint, movement, STILL_SHARE, tallest, tiltLook } from './framing'

describe('F9 bands: clear space above the head and below the feet', () => {
  it('ALLOW: one person between the bands, filling them', () => {
    expect(checkBands([standing(0.1, 0.9)])).toBeNull()
    expect(liveHint(null, 'front', true)).toMatch(/stay still/)
  })

  it('DENY: head in the top band, feet in the bottom band, too small, off the side, nobody, two people', () => {
    expect(checkBands([standing(0.04, 0.9)])).toBe('head_band')
    expect(liveHint('head_band', 'front', true)).toBe('Leave space above the head: step back or zoom out.')
    expect(checkBands([standing(0.1, 0.97)])).toBe('feet_band')
    expect(liveHint('feet_band', 'front', true)).toBe('Leave space below the feet: step back or zoom out.')
    expect(checkBands([standing(0.3, 0.7)])).toBe('too_small')
    expect(liveHint('too_small', 'side', null)).toMatch(/^Zoom in/)
    expect(checkBands([standing(0.1, 0.9, 0.08)])).toBe('side_edge')
    expect(checkBands([])).toBe('no_person')
    expect(checkBands([standing(0.1, 0.9), standing(0.3, 0.6, 0.8)])).toBe('other_people')
    expect(liveHint('other_people', 'back', null)).toMatch(/nobody else/)
  })

  it('the participant is the tallest person; a span needs head, shoulders, hips and feet', () => {
    const big = standing(0.1, 0.9)
    expect(tallest([standing(0.4, 0.6, 0.8), big])).toBe(big)
    expect(bodySpan(standing().map((q, i) => (i <= 10 ? { x: NaN, y: NaN } : q)))).toBeNull()
  })

  it('front and back hint "Arms a little away from the body"; side never does', () => {
    expect(armsAway(standing(0.1, 0.9, 0.5, 0.12))).toBe(true)
    expect(armsAway(standing(0.1, 0.9, 0.5, 0.0))).toBe(false)
    expect(liveHint(null, 'front', false)).toBe('Arms a little away from the body.')
    expect(liveHint(null, 'back', false)).toBe('Arms a little away from the body.')
    expect(liveHint(null, 'side', false)).toMatch(/stay still/)
  })
})

describe('F9 shutter: still for about 1 s, then 3, 2, 1', () => {
  it('holds, counts 3 2 1, fires once', () => {
    const s = createShutter()
    expect(s.feed(true, 0)).toBe('hold')
    expect(s.feed(true, 900)).toBe('hold')
    expect(s.feed(true, 1000)).toBe(3)
    expect(s.feed(true, 2100)).toBe(2)
    expect(s.feed(true, 3100)).toBe(1)
    expect(s.feed(true, 4000)).toBe(0)
    expect(s.feed(true, 4300)).toBeNull()
  })

  it('DENY: moving or leaving the bands resets the count; no tilt input at all', () => {
    const s = createShutter()
    s.feed(true, 0)
    expect(s.feed(true, 1500)).toBe(3)
    expect(s.feed(false, 1700)).toBeNull()
    expect(s.feed(true, 1800)).toBe('hold')
    expect(createShutter.length).toBeLessThanOrEqual(2) // still time and count only, no level
  })

  it('movement: a still body is under the limit, a step is over it', () => {
    const a = standing()
    expect(movement(a, a)).toBe(0)
    expect(movement(a, standing(0.1, 0.9, 0.53))).toBeGreaterThan(STILL_SHARE)
    expect(movement(a, standing(0.1, 0.9, 0.505))).toBeLessThan(STILL_SHARE)
  })
})

describe('F9 soft tilt bar: never blocks', () => {
  it('green near upright, amber leaning, none without a reading', () => {
    expect(tiltLook({ pitch: 2, roll: -1 })).toBe('green')
    expect(tiltLook({ pitch: 12, roll: 0 })).toBe('amber')
    expect(tiltLook(null)).toBe('none')
  })
})

describe('F9 body points', () => {
  it('DENY: no face points are kept, only shoulders, hips, knees, ankles and heels', () => {
    const pts = bodyPoints(standing(), 1200, 1600)
    expect(Object.keys(pts).sort()).toEqual(
      ['left_ankle', 'left_heel', 'left_hip', 'left_knee', 'left_shoulder', 'right_ankle', 'right_heel', 'right_hip', 'right_knee', 'right_shoulder'].sort(),
    )
    expect(JSON.stringify(pts)).not.toMatch(/nose|eye|ear|mouth/)
    expect(pts.left_heel).toEqual({ x: 540, y: 1440 })
  })
})
