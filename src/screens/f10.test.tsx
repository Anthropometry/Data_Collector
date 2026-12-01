// @vitest-environment jsdom
/** F10 Photos screen: Choose from gallery next to the camera, refusals in plain words, review, Use, three views. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ViewFlow } from './Views'
import type { CameraEnv } from '../cameraEnv'
import { ViewRefused, type SafeView } from '../lib/set2/captureView'
import { PhotoRefused } from '../lib/set2/photoFile'
import type { ViewName } from '../lib/set2/framing'
import type { ViewShot } from '../lib/viewQueue'

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:fake')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const fakeView = (view: ViewName): SafeView =>
  ({
    view,
    mask: new Uint8Array([0x89]),
    photo: new Uint8Array([0xff]),
    width: 1200,
    height: 1600,
    bodyPoints: {},
    headTopY: 100,
    heelY: 1500,
    facesDetected: 0,
    headOutlineOk: true,
    tool: 't',
    toolVersion: 'v',
    source: 'upload',
    maskMeta: { crop: [0, 0, 1, 1], frame: [1200, 1600], ms: { pose: 1, mask: 1, face: 1 }, sharpness: 0.01 },
  }) as SafeView

function setup(chooseView: CameraEnv['chooseView'] = vi.fn(async (_f, view) => ({ made: fakeView(view), photoDate: { at: '2026-11-29T10:20:00.000Z', source: 'file' as const } }))) {
  const env: CameraEnv = {
    prepare: vi.fn(async () => 'ready' as const),
    askMotion: async () => true,
    start: vi.fn(async () => () => {}),
    watchTilt: () => () => {},
    watchBody: () => () => {},
    watchPeople: () => () => {},
    grab: vi.fn(),
    grabView: vi.fn(),
    chooseView,
    now: () => Date.parse('2026-11-29T10:31:00Z'),
    phoneModel: null,
  }
  const save = vi.fn<(s: ViewShot) => Promise<void>>(async () => {})
  const onDone = vi.fn()
  render(<ViewFlow env={env} typedHeightCm={165} consentAt="2026-11-29T10:00:00Z" save={save} onDone={onDone} onLater={vi.fn()} cue={vi.fn()} />)
  return { env, save, onDone }
}

const btn = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement
const pick = (view: string, f = new File([new Uint8Array(4)], 'IMG.jpg', { type: 'image/jpeg' })) =>
  fireEvent.change(screen.getByLabelText(`${view} photo file`), { target: { files: [f] } })

async function confirmAndUse(arms: boolean) {
  await screen.findByText(/from the phone’s photos/)
  fireEvent.click(btn('No A4 sheet'))
  const yes = screen.getAllByRole('button', { name: 'Yes' })
  fireEvent.click(yes[0])
  if (arms) fireEvent.click(yes[1])
  fireEvent.click(btn(/^Use, /))
}

describe('F10 Choose from gallery', () => {
  it('offered next to the camera; no tick box, one plain line; the camera files get ready first', async () => {
    const { env } = setup()
    fireEvent.click(screen.getAllByRole('button', { name: 'Choose from gallery' })[0])
    await screen.findByRole('heading', { name: 'Front photo' })
    expect(env.prepare).toHaveBeenCalled()
    expect(env.start).not.toHaveBeenCalled()
    screen.getByText('Use photos you took of this participant during this visit.')
    expect(screen.queryByRole('checkbox')).toBeNull()
    btn('Choose the front photo')
    btn('Use the camera instead')
  })

  it('ALLOW: front, side, back from the gallery; each saved with no zoom and its date; then done', async () => {
    const { env, save, onDone } = setup()
    fireEvent.click(screen.getAllByRole('button', { name: 'Choose from gallery' })[0])
    for (const [view, arms] of [['Front', true], ['Side', false], ['Back', true]] as const) {
      await screen.findByRole('heading', { name: `${view} photo` })
      pick(view)
      await confirmAndUse(arms)
    }
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(env.chooseView).toHaveBeenCalledWith(expect.any(File), 'front', '2026-11-29T10:00:00Z')
    expect(save).toHaveBeenCalledTimes(3)
    expect(save.mock.calls[0][0]).toMatchObject({ zoom: null, pitch: null, roll: null, photoDate: { at: '2026-11-29T10:20:00.000Z', source: 'file' }, a4Points: [] })
  })

  it('DENY: a photo from before the consent, or the wrong view, is refused in plain words; nothing saved', async () => {
    const chooseView = vi
      .fn<CameraEnv['chooseView']>()
      .mockRejectedValueOnce(new PhotoRefused('before_consent'))
      .mockRejectedValueOnce(new ViewRefused('wrong_view', 'side'))
    const { save } = setup(chooseView)
    fireEvent.click(screen.getAllByRole('button', { name: 'Choose from gallery' })[0])
    await screen.findByRole('heading', { name: 'Front photo' })
    pick('Front')
    expect((await screen.findAllByText('Only photos taken during this visit, after consent, can be used.')).length).toBeGreaterThan(0)
    pick('Front')
    expect((await screen.findAllByText('This looks like a side photo. Choose the front photo.')).length).toBeGreaterThan(0)
    expect(save).not.toHaveBeenCalled()
  })

  it('Choose another goes back to the gallery for the same view', async () => {
    setup()
    fireEvent.click(screen.getAllByRole('button', { name: 'Choose from gallery' })[0])
    await screen.findByRole('heading', { name: 'Front photo' })
    pick('Front')
    await screen.findByText(/from the phone’s photos/)
    fireEvent.click(btn('Choose another'))
    await screen.findByRole('heading', { name: 'Front photo' })
  })
})
