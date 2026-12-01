// @vitest-environment jsdom
/** F9 camera screen: no level lock, bands, still → 3 2 1, Take now, review with A4 taps, three views. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ViewFlow } from './Views'
import { PracticeList } from './Practice'
import type { CameraEnv } from '../cameraEnv'
import type { Tilt } from '../lib/level'
import type { Person } from '../lib/pose'
import type { PracticeRow } from '../lib/practice'
import { ViewRefused, type SafeView } from '../lib/set2/captureView'
import type { ViewName } from '../lib/set2/framing'
import { standing } from '../lib/__fixtures__/standing'
import type { ViewShot } from '../lib/viewQueue'

let clock = 0
let peopleCb: ((p: Person[] | null) => void) | null = null
let tiltCb: ((t: Tilt | null) => void) | null = null

beforeEach(() => {
  clock = 0
  peopleCb = null
  tiltCb = null
  URL.createObjectURL = vi.fn(() => 'blob:fake')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const fakeView = (view: ViewName, over: Partial<SafeView> = {}): SafeView =>
  ({
    view,
    mask: new Uint8Array([0x89]),
    photo: new Uint8Array([0xff]),
    width: 1200,
    height: 1600,
    bodyPoints: {},
    headTopY: 100,
    heelY: 1799 - 100, // 1600 rows tall → 160 cm at 10 px/cm
    facesDetected: 1,
    headOutlineOk: true,
    tool: 't',
    toolVersion: 'v',
    maskMeta: { crop: [0, 0, 1, 1], frame: [1200, 1600], ms: { pose: 1, mask: 1, face: 1 } },
    ...over,
  }) as SafeView

function env(over: Partial<CameraEnv> = {}) {
  const grabView = vi.fn(async (_v: HTMLVideoElement, _z: number, view: ViewName) => fakeView(view))
  const e: CameraEnv = {
    prepare: async () => 'ready',
    askMotion: async () => true,
    start: async () => () => {},
    watchTilt: (cb) => {
      tiltCb = cb
      return () => {}
    },
    watchBody: () => () => {},
    watchPeople: (_v, _z, cb) => {
      peopleCb = cb
      return () => {}
    },
    grab: vi.fn(),
    grabView,
    chooseView: vi.fn(),
    now: () => clock,
    phoneModel: null,
    ...over,
  }
  return { e, grabView: (over.grabView as typeof grabView | undefined) ?? grabView }
}

function renderFlow(o: { env?: CameraEnv; fromFinish?: boolean; typed?: number | null; saved?: ViewName[] } = {}) {
  const save = vi.fn<(s: ViewShot) => Promise<void>>(async () => {})
  const onDone = vi.fn()
  const onLater = vi.fn()
  const cue = vi.fn()
  const made = env()
  render(<ViewFlow env={o.env ?? made.e} fromFinish={o.fromFinish} saved={o.saved} typedHeightCm={o.typed ?? null} save={save} onDone={onDone} onLater={onLater} cue={cue} />)
  return { save, onDone, onLater, cue, grabView: made.grabView }
}

const btn = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement
const hint = () => screen.getByRole('status', { name: 'Hint' }).textContent

async function openCamera() {
  fireEvent.click(btn('Open the camera'))
  await waitFor(() => expect(peopleCb).not.toBeNull())
}
/** Feed the same people every 250 ms for `ms`. */
function feed(people: Person[] | null, ms: number) {
  for (let t = 0; t <= ms; t += 250) {
    act(() => {
      clock += 250
      peopleCb!(people)
    })
  }
}

describe('F9 camera', () => {
  it('after Finish: asks first; Later leaves without opening the camera', () => {
    const { onLater } = renderFlow({ fromFinish: true })
    screen.getByText(/covers the face before anything is kept/)
    fireEvent.click(btn('Later'))
    expect(onLater).toHaveBeenCalled()
  })

  it('set-up shows the three BodyM poses and the A4 sheet long side to the camera', () => {
    renderFlow()
    screen.getByRole('img', { name: /Front: arms a little away from the body, feet apart/ })
    screen.getByRole('img', { name: /Side: arms close to the body, feet together/ })
    screen.getByRole('img', { name: /Back/ })
    screen.getByText(/long side towards the camera/)
  })

  it('one still person inside the bands: hold, then 3 2 1 with a cue each, then the photo; tilt never blocks', async () => {
    const { grabView, cue } = renderFlow()
    await openCamera()
    act(() => tiltCb!({ pitch: 14, roll: 6 })) // badly tilted: amber, but no block
    expect(screen.getByRole('status', { name: 'Tilt' }).className).toMatch(/amber/)
    feed([standing(0.1, 0.9)], 600)
    expect(hint()).toBe('Hold still…')
    feed([standing(0.1, 0.9)], 4000)
    await waitFor(() => expect(grabView).toHaveBeenCalledTimes(1))
    expect(grabView.mock.calls[0][2]).toBe('front')
    expect(cue.mock.calls.map((c) => c[0])).toEqual(['tick', 'tick', 'tick', 'shot'])
    await waitFor(() => screen.getByRole('img', { name: 'Face-hidden photo' }))
    screen.getByRole('img', { name: 'Body outline (mask)' })
  })

  it('DENY: head in the top band or feet in the bottom band → hint, no countdown, no photo', async () => {
    const { grabView } = renderFlow()
    await openCamera()
    feed([standing(0.03, 0.9)], 5000)
    expect(hint()).toBe('Leave space above the head: step back or zoom out.')
    feed([standing(0.1, 0.98)], 5000)
    expect(hint()).toBe('Leave space below the feet: step back or zoom out.')
    expect(screen.queryByLabelText('Countdown')).toBeNull()
    expect(grabView).not.toHaveBeenCalled()
  })

  it('DENY: someone else in the picture, or the person moving → no photo', async () => {
    const { grabView } = renderFlow()
    await openCamera()
    feed([standing(0.1, 0.9), standing(0.4, 0.7, 0.85)], 5000)
    expect(hint()).toMatch(/nobody else/)
    for (let i = 0; i < 20; i++) feed([standing(0.1, 0.9, i % 2 ? 0.45 : 0.55)], 0)
    expect(grabView).not.toHaveBeenCalled()
  })

  it('Take now works at any time, also on a slow phone with no live checks', async () => {
    const { grabView } = renderFlow()
    await openCamera()
    feed(null, 0)
    expect(hint()).toMatch(/too slow for the automatic shutter/)
    fireEvent.click(btn('Take now'))
    await waitFor(() => expect(grabView).toHaveBeenCalledTimes(1))
  })

  it('DENY: a refused frame shows why, stays on the camera, nothing to review', async () => {
    const { e } = env({ grabView: vi.fn(async () => Promise.reject(new ViewRefused('arms_touching'))) })
    renderFlow({ env: e })
    await openCamera()
    fireEvent.click(btn('Take now'))
    await waitFor(() => screen.getByText('Ask the person to hold the arms a little away from the body, then take again.'))
    expect(screen.queryByRole('img', { name: 'Face-hidden photo' })).toBeNull()
  })
})

describe('F9 review', () => {
  async function toReview(o: { typed?: number | null } = {}) {
    const r = renderFlow({ typed: o.typed })
    await openCamera()
    fireEvent.click(btn('Take now'))
    await waitFor(() => screen.getByRole('img', { name: 'Face-hidden photo' }))
    const area = screen.getByRole('button', { name: /tap the two ends of the A4/ })
    vi.spyOn(area, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 300, height: 400, right: 300, bottom: 400, x: 0, y: 0, toJSON: () => ({}) })
    return { ...r, area }
  }

  it('Use needs the body Yes, the arms Yes (front) and the A4 edge tapped twice; A4 points stored in photo pixels', async () => {
    const { save, area } = await toReview()
    const use = () => btn('Use, next view')
    expect(use().disabled).toBe(true)
    fireEvent.click(within(screen.getByRole('group', { name: /Whole body inside the outline/ })).getByRole('button', { name: 'Yes' }))
    fireEvent.click(within(screen.getByRole('group', { name: /Arms apart from the waist/ })).getByRole('button', { name: 'Yes' }))
    expect(use().disabled).toBe(true)
    fireEvent.click(area, { clientX: 100, clientY: 390 })
    expect(use().disabled).toBe(true)
    fireEvent.click(area, { clientX: 174.25, clientY: 390 })
    screen.getAllByLabelText(/A4 point/)
    fireEvent.click(use())
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1))
    const s = save.mock.calls[0][0]
    expect(s.a4Points).toEqual([{ x: 400, y: 1560 }, { x: 697, y: 1560 }])
    expect(s.a4Side).toBe('long')
    expect(s.made.view).toBe('front')
  })

  it('No A4 sheet saves with no points; the arms question is No → take again, no Use', async () => {
    const { save } = await toReview()
    fireEvent.click(within(screen.getByRole('group', { name: /Whole body/ })).getByRole('button', { name: 'Yes' }))
    fireEvent.click(within(screen.getByRole('group', { name: /Arms apart/ })).getByRole('button', { name: 'No' }))
    fireEvent.click(btn('No A4 sheet'))
    screen.getByText(/No A4 sheet: the typed height is used/)
    expect(btn('Use, next view').disabled).toBe(true)
    screen.getByText(/hold the arms a little away/)
    fireEvent.click(within(screen.getByRole('group', { name: /Arms apart/ })).getByRole('button', { name: 'Yes' }))
    fireEvent.click(btn('Use, next view'))
    await waitFor(() => expect(save.mock.calls[0][0].a4Points).toEqual([]))
  })

  it('height cross-check: warns at more than 3 cm, quiet within', async () => {
    const { area } = await toReview({ typed: 155 })
    fireEvent.click(area, { clientX: 100, clientY: 390 })
    fireEvent.click(area, { clientX: 174.25, clientY: 390 })
    screen.getByText(/Height from the photo: 160\.0 cm · typed: 155\.0 cm\. They differ by more than 3 cm\. Measure the height again\./)
    fireEvent.click(btn('Clear taps'))
    expect(screen.queryByText(/Height from the photo/)).toBeNull()
  })

  it('the head outline flag is explained when the face cover went past the outline', async () => {
    const { e } = env({ grabView: vi.fn(async (_v: HTMLVideoElement, _z: number, view: ViewName) => fakeView(view, { headOutlineOk: false })) })
    renderFlow({ env: e })
    await openCamera()
    fireEvent.click(btn('Take now'))
    await waitFor(() => screen.getByText(/Part of the face was outside the outline/))
  })

  it('front → side → back, then done; the side view asks no arms question; starts at the first missing view', async () => {
    const { save, onDone } = renderFlow({ saved: ['front'] })
    await openCamera()
    for (const view of ['side', 'back'] as ViewName[]) {
      fireEvent.click(btn('Take now'))
      await waitFor(() => screen.getByRole('img', { name: 'Face-hidden photo' }))
      fireEvent.click(within(screen.getByRole('group', { name: /Whole body/ })).getByRole('button', { name: 'Yes' }))
      if (view === 'side') expect(screen.queryByRole('group', { name: /Arms apart/ })).toBeNull()
      else fireEvent.click(within(screen.getByRole('group', { name: /Arms apart/ })).getByRole('button', { name: 'Yes' }))
      fireEvent.click(btn('No A4 sheet'))
      fireEvent.click(btn(view === 'back' ? 'Use, all three done' : 'Use, next view'))
      await waitFor(() => expect(save.mock.calls.at(-1)![0].made.view).toBe(view))
    }
    await waitFor(() => expect(onDone).toHaveBeenCalled())
  })

  it('Retake goes back to the camera without saving', async () => {
    const { save } = await toReview()
    fireEvent.click(btn('Retake'))
    await waitFor(() => screen.getByRole('button', { name: 'Take now' }))
    expect(save).not.toHaveBeenCalled()
  })
})

describe('list (F9)', () => {
  const row = (over: Partial<PracticeRow>): PracticeRow => ({ id: 'a', practiceNo: 1, ageGroup: 'adult', status: 'draft', createdAt: '2026-11-09T09:00:00Z', waiting: false, hasConsent: true, ...over })

  it('Photos only for measured participants without all three views; all three in has none', async () => {
    const onPhotos = vi.fn()
    render(
      <PracticeList
        load={async () => [row({ id: 'a', practiceNo: 1 }), row({ id: 'b', practiceNo: 2, measured: true, viewsDone: 1 }), row({ id: 'c', practiceNo: 3, measured: true, photosDone: true, viewsDone: 3 })]}
        remove={vi.fn()}
        onNew={vi.fn()}
        onBack={vi.fn()}
        onMeasure={vi.fn()}
        onPhotos={onPhotos}
      />,
    )
    const b = await waitFor(() => screen.getByRole('listitem', { name: 'Practice P-0002' }))
    within(b).getByText(/Measured · photos needed/)
    fireEvent.click(within(b).getByRole('button', { name: 'Photos' }))
    expect(onPhotos).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }))
    const c = screen.getByRole('listitem', { name: 'Practice P-0003' })
    within(c).getByText(/Photos done · show the participant/)
    expect(within(c).queryByRole('button', { name: 'Photos' })).toBeNull()
  })
})
