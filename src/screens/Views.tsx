/**
 * F9 camera (specs/F9-practice-set2.md "Photos → mask + face-hidden photo"): BodyM pose, front, side
 * and back. No level lock: a soft tilt bar that never blocks. Head and feet bands keep clear space
 * above the head and below the heels. The shutter fires when one person is inside the bands and
 * still for about a second, after "3, 2, 1"; Take now is always there.
 * The collector only ever sees the face-hidden photo and the mask (made inside env.grabView).
 * Review: photo and mask side by side, two ends of the A4 edge tapped (or No A4 sheet), body and
 * arms questions, then Use or Retake.
 * F10: Choose from gallery, per view: a photo the collector took during this visit, checked on the
 * phone against the BodyM standard and made into the same mask and face-hidden photo.
 */
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import { Button, Choice, ErrorText, ModeBanner, Page, Title } from '../components/ui'
import { BodyMPose } from '../components/BodyMPose'
import { StepBar } from '../components/StepBar'
import type { CameraEnv } from '../cameraEnv'
import { CAMERA_DOWNLOAD_MB } from '../lib/cameraFiles'
import { FRAME_ASPECT, ZOOM } from '../lib/blur'
import type { Tilt } from '../lib/level'
import type { Person } from '../lib/pose'
import { A4_SIDE_FOR_VIEW, heightDiffers, heightFromA4, tapToPhoto, type Pt } from '../lib/set2/a4'
import { refusalText, ViewRefused, type SafeView } from '../lib/set2/captureView'
import { photoRefusalText, PhotoRefused } from '../lib/set2/photoFile'
import { browserCue, type Cue } from '../lib/set2/cue'
import { armsAway, BAND, checkBands, createShutter, liveHint, movement, STILL_SHARE, tallest, tiltLook, VIEWS, type LiveProblem, type ViewName } from '../lib/set2/framing'
import type { ViewShot } from '../lib/viewQueue'
import { useScreenOn } from '../lib/wakeLock'

export interface ViewFlowProps {
  env: CameraEnv
  /** Opened straight after Finish on the measurements: ask first ("Take photos" / "Later"). */
  fromFinish?: boolean
  /** Views already saved (on the phone or the server): the camera starts at the first missing one. */
  saved?: readonly ViewName[]
  /** The typed height (cm) for the A4 cross-check; null when not measured. */
  typedHeightCm: number | null
  save: (shot: ViewShot) => Promise<void>
  /** F10: when the participant's record was started (consent), for the gallery photo's date check. */
  consentAt?: string | null
  onDone: () => void
  onLater: () => void
  cue?: Cue
}

type Step = 'ask' | 'setup' | 'camera' | 'gallery' | 'review'

const TITLE: Record<ViewName, string> = { front: 'Front', side: 'Side', back: 'Back' }
const POSE_TEXT: Record<ViewName, string> = {
  front: 'Facing the camera, upright, arms down and held a little away from the body (a gap between arm and waist), feet apart, looking ahead.',
  side: 'Left side to the camera, upright, arms down and close to the body, feet together, looking ahead.',
  back: 'Back to the camera, same stance as the front: arms a little away from the body, feet apart.',
}

const errorText = (e: unknown, view?: ViewName) =>
  e instanceof ViewRefused
    ? refusalText(e.reason, { view, looksLike: e.looksLike })
    : e instanceof PhotoRefused
      ? photoRefusalText(e.reason)
      : 'The photo could not be made. Try again.'

export function ViewFlow({ env, fromFinish = false, saved = [], typedHeightCm, save, consentAt = null, onDone, onLater, cue = browserCue }: ViewFlowProps) {
  useScreenOn()
  const firstMissing = VIEWS.find((v) => !saved.includes(v)) ?? 'front'
  const [step, setStep] = useState<Step>(fromFinish ? 'ask' : 'setup')
  const [view, setView] = useState<ViewName>(firstMissing)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [getting, setGetting] = useState<[number, number] | null>(null)
  const [tilt, setTilt] = useState<Tilt | null>(null)
  const [problem, setProblem] = useState<LiveProblem | null | undefined>(undefined)
  const [arms, setArms] = useState<boolean | null>(null)
  const [slow, setSlow] = useState(false)
  const [count, setCount] = useState<number | 'hold' | null>(null)
  const [zoom, setZoom] = useState(1.5)
  const zoomNow = useRef(1.5)
  const changeZoom = (d: number) => {
    const z = Math.round(Math.min(ZOOM.max, Math.max(ZOOM.min, zoomNow.current + d)) * 10) / 10
    zoomNow.current = z
    setZoom(z)
  }

  const [shot, setShot] = useState<{
    made: SafeView
    tilt: Tilt | null
    zoom: number | null
    takenAt: string
    photoUrl: string
    maskUrl: string
    photoDate?: { at: string; source: 'file' | 'chosen' }
  } | null>(null)
  /** F10: where the next view comes from (the collector can switch on any view). */
  const [mode, setMode] = useState<'camera' | 'gallery'>('camera')
  const fileInput = useRef<HTMLInputElement>(null)
  const [taps, setTaps] = useState<Pt[]>([])
  const [noA4, setNoA4] = useState(false)
  const [body, setBody] = useState<boolean | null>(null)
  const [armsOk, setArmsOk] = useState<boolean | null>(null)

  const video = useRef<HTMLVideoElement>(null)
  const stop = useRef<(() => void) | null>(null)
  const shutter = useRef(createShutter())
  const shooting = useRef(false)
  const lastTilt = useRef<Tilt | null>(null)
  const lastPerson = useRef<Person | null>(null)
  const lastCount = useRef<number | 'hold' | null>(null)

  useEffect(
    () => () => {
      stop.current?.()
      stop.current = null
    },
    [],
  )
  useEffect(
    () => () => {
      if (shot) {
        URL.revokeObjectURL(shot.photoUrl)
        URL.revokeObjectURL(shot.maskUrl)
      }
    },
    [shot],
  )

  const shoot = useCallback(async () => {
    if (shooting.current || !video.current) return
    shooting.current = true
    setBusy(true)
    try {
      const z = zoomNow.current
      const made = await env.grabView(video.current, z, view)
      cue('shot')
      const photoUrl = URL.createObjectURL(new Blob([made.photo as BlobPart], { type: 'image/jpeg' }))
      const maskUrl = URL.createObjectURL(new Blob([made.mask as BlobPart], { type: 'image/png' }))
      setShot({ made, tilt: lastTilt.current, zoom: z, takenAt: new Date(env.now()).toISOString(), photoUrl, maskUrl })
      setTaps([])
      setNoA4(false)
      setBody(null)
      setArmsOk(null)
      setError('')
      setStep('review')
    } catch (e) {
      setError(errorText(e))
    } finally {
      shooting.current = false
      shutter.current.reset()
      lastCount.current = null
      setCount(null)
      setBusy(false)
    }
  }, [env, view, cue])

  async function chooseFile(file: File | undefined) {
    if (fileInput.current) fileInput.current.value = ''
    if (!file) return
    setBusy(true)
    setError('')
    try {
      const { made, photoDate } = await env.chooseView(file, view, consentAt)
      const photoUrl = URL.createObjectURL(new Blob([made.photo as BlobPart], { type: 'image/jpeg' }))
      const maskUrl = URL.createObjectURL(new Blob([made.mask as BlobPart], { type: 'image/png' }))
      setShot({ made, tilt: null, zoom: null, takenAt: new Date(env.now()).toISOString(), photoUrl, maskUrl, photoDate })
      setTaps([])
      setNoA4(false)
      setBody(null)
      setArmsOk(null)
      setStep('review')
    } catch (e) {
      setError(errorText(e, view))
    } finally {
      setBusy(false)
    }
  }

  // Tilt: shown, stored, never blocks.
  useEffect(() => {
    if (step !== 'camera') return
    return env.watchTilt((t) => {
      lastTilt.current = t
      setTilt(t)
    })
  }, [step, env])

  // Live people → bands, stillness, shutter.
  useEffect(() => {
    if (step !== 'camera' || !video.current) return
    shutter.current.reset()
    lastPerson.current = null
    setProblem(undefined)
    setSlow(false)
    return env.watchPeople(
      video.current,
      () => zoomNow.current,
      (people) => {
        if (people === null) {
          setSlow(true)
          setCount(null)
          return
        }
        const p = checkBands(people)
        const main = tallest(people)
        const still = !!main && !!lastPerson.current && movement(lastPerson.current, main) < STILL_SHARE
        lastPerson.current = main
        setProblem(p)
        setArms(main ? armsAway(main) : null)
        if (shooting.current) return
        const c = shutter.current.feed(p === null && still, env.now())
        if (typeof c === 'number' && c !== lastCount.current && c > 0) cue('tick')
        lastCount.current = c
        setCount(c)
        if (c === 0) void shoot()
      },
    )
  }, [step, env, shoot, cue])

  /** The camera tools (also used for gallery photos): downloaded once. */
  async function toolsReady(): Promise<boolean> {
    const ready = await env.prepare((done, total) => setGetting(done < total ? [done, total] : null))
    setGetting(null)
    if (ready === 'unsupported') {
      setError('This phone can’t take study photos: its browser is too old for the face cover. Use another phone for the photos.')
      return false
    }
    if (ready === 'no_signal') {
      setError('The camera needs signal once to get ready. Try again when you have signal.')
      return false
    }
    return true
  }

  async function openGallery() {
    setError('')
    setBusy(true)
    try {
      if (!(await toolsReady())) return
      stop.current?.()
      stop.current = null
      setMode('gallery')
      setStep('gallery')
    } finally {
      setGetting(null)
      setBusy(false)
    }
  }

  async function openCamera() {
    void env.askMotion() // iPhone: inside the tap, before anything waits
    setError('')
    setBusy(true)
    try {
      if (!(await toolsReady())) return
      setMode('camera')
      if (!stop.current) stop.current = await env.start(video.current!)
      else await video.current?.play().catch(() => undefined)
      setStep('camera')
    } catch {
      setError('The camera could not open. Allow the camera for this site in the browser settings, then try again.')
    } finally {
      setGetting(null)
      setBusy(false)
    }
  }

  function backToCamera(message = '') {
    setShot(null)
    setError(message)
    if (mode === 'gallery') return setStep('gallery')
    setStep('camera')
    void video.current?.play().catch(() => undefined)
  }

  function tapPhoto(e: MouseEvent<HTMLDivElement>) {
    if (!shot || noA4 || taps.length >= 2) return
    const r = e.currentTarget.getBoundingClientRect()
    if (!r.width || !r.height) return
    setTaps((t) => [...t, tapToPhoto({ x: e.clientX - r.left, y: e.clientY - r.top }, r.width, r.height, shot.made.width, shot.made.height)])
  }

  const needArms = view !== 'side'
  const a4Done = noA4 || taps.length === 2
  const ready = !!shot && body === true && (!needArms || armsOk === true) && a4Done
  const fromA4 = shot && taps.length === 2 ? heightFromA4(shot.made.headTopY, shot.made.heelY, taps, A4_SIDE_FOR_VIEW[view]) : null
  const differs = heightDiffers(fromA4, typedHeightCm)

  async function use() {
    if (!shot || !ready) return
    setBusy(true)
    try {
      await save({
        made: shot.made,
        pitch: shot.tilt?.pitch ?? null,
        roll: shot.tilt?.roll ?? null,
        zoom: shot.zoom,
        takenAt: shot.takenAt,
        photoDate: shot.photoDate ?? null,
        a4Points: noA4 ? [] : taps,
        a4Side: A4_SIDE_FOR_VIEW[view],
      })
      const next = VIEWS[VIEWS.indexOf(view) + 1]
      if (next) {
        setView(next)
        backToCamera()
      } else {
        stop.current?.()
        stop.current = null
        setShot(null)
        onDone()
      }
    } catch {
      setError('Could not save on this phone. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const look = tiltLook(tilt)
  const hint = slow ? 'This phone is too slow for the automatic shutter. Use Take now when the person is ready.' : problem === undefined ? 'Looking for the person…' : liveHint(problem, view, arms)

  return (
    <Page>
      <ModeBanner real={false} />
      {step !== 'camera' && <StepBar at="photos" />}
      {step === 'ask' && (
        <>
          <Title>Measurements saved</Title>
          <p>Next: three photos, front, side and back. The phone covers the face before anything is kept, and keeps the outline of the body.</p>
          <Button onClick={() => setStep('setup')}>Take photos</Button>
          <Button variant="secondary" onClick={onLater}>
            Later
          </Button>
        </>
      )}

      {step === 'setup' && (
        <>
          <p className="text-sm font-semibold text-slate-600">Photos · before you start</p>
          <Title>Set up</Title>
          <div className="grid grid-cols-3 gap-2 rounded-xl bg-white p-2">
            {VIEWS.map((v) => (
              <figure key={v} className="text-center">
                <BodyMPose view={v} size={130} />
                <figcaption className="font-semibold">{TITLE[v]}</figcaption>
              </figure>
            ))}
          </div>
          <ul className="list-disc space-y-1 pl-5">
            <li>A plain wall behind, the floor visible, good light from the front.</li>
            <li>
              <b>Only the participant</b> in the picture. Shoes off; light clothing as recorded.
            </li>
            <li>
              A <b>plain A4 sheet</b> flat on the floor at the feet, <b>long side towards the camera</b>.
            </li>
            <li>Stand back 2.5 to 3 m and use the zoom. Keep clear space above the head and below the feet.</li>
          </ul>
          {getting && (
            <p role="status" className="rounded-lg bg-slate-100 p-3 text-center">
              Getting the camera ready (one time, about {CAMERA_DOWNLOAD_MB} MB)… {getting[0]} of {getting[1]}
            </p>
          )}
          <ErrorText>{error}</ErrorText>
          <Button disabled={busy} onClick={() => void openCamera()}>
            {busy ? (getting ? 'Getting the camera ready…' : 'Opening the camera…') : 'Open the camera'}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => void openGallery()}>
            Choose from gallery
          </Button>
          <Button variant="secondary" onClick={onLater}>
            Back
          </Button>
        </>
      )}

      {step === 'gallery' && (
        <>
          <p className="text-sm font-semibold text-slate-600">
            {TITLE[view]} · {VIEWS.indexOf(view) + 1} of 3 · from the gallery
          </p>
          <Title>{TITLE[view]} photo</Title>
          <div className="flex justify-center rounded-xl bg-white p-2">
            <BodyMPose view={view} size={160} />
          </div>
          <p>{POSE_TEXT[view]}</p>
          <p className="rounded-lg bg-white p-3">Use photos you took of this participant during this visit.</p>
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
            className="hidden"
            aria-label={`${TITLE[view]} photo file`}
            onChange={(e) => void chooseFile(e.currentTarget.files?.[0])}
          />
          <ErrorText>{error}</ErrorText>
          <Button disabled={busy} onClick={() => fileInput.current?.click()}>
            {busy ? 'Checking the photo…' : `Choose the ${TITLE[view].toLowerCase()} photo`}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => void openCamera()}>
            Use the camera instead
          </Button>
          <Button variant="secondary" onClick={onLater}>
            Stop for now
          </Button>
        </>
      )}

      {/* The video stays mounted so the camera is not re-opened for each view. Camera screens stay dark. */}
      <div className={step === 'camera' ? 'flex flex-col gap-3 rounded-2xl bg-neutral-900 p-3 text-white' : 'hidden'}>
        <div className="flex items-center justify-between">
          <p className="text-lg font-bold">
            {TITLE[view]} · {VIEWS.indexOf(view) + 1} of 3
          </p>
          <span
            role="status"
            aria-label="Tilt"
            className={`rounded-full px-3 py-1 text-sm font-semibold ${look === 'green' ? 'bg-emerald-600' : look === 'amber' ? 'bg-amber-500 text-neutral-900' : 'bg-neutral-600'}`}
          >
            {tilt ? `Tilt ${Math.round(tilt.pitch)}° / ${Math.round(tilt.roll)}°` : 'Tilt: no reading'}
          </span>
        </div>
        <p className="text-base">{POSE_TEXT[view]}</p>
        <div className="relative mx-auto overflow-hidden rounded-xl bg-black" style={{ aspectRatio: String(FRAME_ASPECT), width: `min(100%, calc(56vh * ${FRAME_ASPECT}))` }}>
          <video ref={video} className="absolute inset-0 h-full w-full object-cover" style={{ transform: `scale(${zoom})` }} playsInline muted />
          <div aria-hidden className="absolute inset-x-0 top-0 border-b-2 border-dashed border-amber-300 bg-black/35" style={{ height: `${BAND * 100}%` }} />
          <div aria-hidden className="absolute inset-x-0 bottom-0 border-t-2 border-dashed border-amber-300 bg-black/35" style={{ height: `${BAND * 100}%` }} />
          {typeof count === 'number' && count > 0 && (
            <div className="absolute inset-0 flex items-center justify-center">
              <span aria-label="Countdown" className="rounded-full bg-black/60 px-8 py-4 font-mono text-7xl font-bold">
                {count}
              </span>
            </div>
          )}
        </div>
        <p role="status" aria-label="Hint" className="rounded-lg bg-neutral-800 p-3 text-lg">
          {count === 'hold' ? 'Hold still…' : hint}
        </p>
        {error && (
          <p role="alert" className="rounded-lg bg-red-100 p-3 text-red-900">
            {error}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" aria-label="Zoom out" disabled={zoom <= ZOOM.min} onClick={() => changeZoom(-0.1)} className="min-h-14 rounded-xl border-2 border-white/60 text-2xl font-bold disabled:opacity-40">
            −
          </button>
          <button type="button" aria-label="Zoom in" disabled={zoom >= ZOOM.max} onClick={() => changeZoom(0.1)} className="min-h-14 rounded-xl border-2 border-white/60 text-2xl font-bold disabled:opacity-40">
            +
          </button>
        </div>
        <Button disabled={busy} onClick={() => void shoot()}>
          {busy ? 'Making the photo…' : 'Take now'}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => void openGallery()}>
          Choose from gallery
        </Button>
        <Button variant="secondary" onClick={onLater}>
          Stop for now
        </Button>
      </div>

      {step === 'review' && shot && (
        <>
          <p className="text-sm font-semibold text-slate-600">
            {TITLE[view]} · check before keeping{shot.made.source === 'upload' ? ' · from the phone’s photos' : ''}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <figure>
              <div className="relative" onClick={tapPhoto} role="button" aria-label="Photo: tap the two ends of the A4 sheet's front edge">
                <img src={shot.photoUrl} alt="Face-hidden photo" className="w-full rounded-lg" />
                {taps.map((t, i) => (
                  <span
                    key={i}
                    aria-label={`A4 point ${i + 1}`}
                    className="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-brand"
                    style={{ left: `${(t.x / shot.made.width) * 100}%`, top: `${(t.y / shot.made.height) * 100}%` }}
                  />
                ))}
              </div>
              <figcaption className="text-center">Face covered</figcaption>
            </figure>
            <figure>
              <img src={shot.maskUrl} alt="Body outline (mask)" className="w-full rounded-lg bg-black" />
              <figcaption className="text-center">Outline</figcaption>
            </figure>
          </div>
          {!shot.made.headOutlineOk && (
            <p role="note" className="rounded-lg bg-amber-50 p-3">
              Part of the face was outside the outline, so it was covered too. The head shape may be a little changed in this photo.
            </p>
          )}

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 font-semibold">A4 sheet: tap the two ends of its front edge on the photo</legend>
            <p className="text-sm text-slate-600">{noA4 ? 'No A4 sheet: the typed height is used.' : `${taps.length} of 2 tapped.`}</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" disabled={!taps.length} onClick={() => setTaps([])}>
                Clear taps
              </Button>
              <Choice
                chosen={noA4}
                onClick={() => {
                  setNoA4((v) => !v)
                  setTaps([])
                }}
              >
                No A4 sheet
              </Choice>
            </div>
            {fromA4 !== null && (
              <p role="status" className={`rounded-lg p-3 ${differs ? 'bg-amber-100 text-amber-950' : 'bg-white'}`}>
                Height from the photo: {fromA4.toFixed(1)} cm{typedHeightCm !== null && ` · typed: ${typedHeightCm.toFixed(1)} cm`}.
                {differs && ' They differ by more than 3 cm. Measure the height again.'}
              </p>
            )}
          </fieldset>

          <YesNo label="Whole body inside the outline, head to heel?" value={body} onChange={setBody} />
          {needArms && <YesNo label="Arms apart from the waist?" value={armsOk} onChange={setArmsOk} />}
          {(body === false || armsOk === false) && (
            <p role="status" className="rounded-lg bg-amber-50 p-3">
              Take it again{armsOk === false ? ': ask the person to hold the arms a little away from the body' : ''}.
            </p>
          )}
          <ErrorText>{error}</ErrorText>
          <Button disabled={!ready || busy} onClick={() => void use()}>
            {busy ? 'Saving…' : VIEWS.indexOf(view) < 2 ? 'Use, next view' : 'Use, all three done'}
          </Button>
          <Button variant="secondary" onClick={() => backToCamera()}>
            {mode === 'gallery' ? 'Choose another' : 'Retake'}
          </Button>
        </>
      )}
    </Page>
  )
}

function YesNo({ label, value, onChange }: { label: string; value: boolean | null; onChange: (v: boolean) => void }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 font-semibold">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        <Choice chosen={value === true} onClick={() => onChange(true)}>
          Yes
        </Choice>
        <Choice chosen={value === false} onClick={() => onChange(false)}>
          No
        </Choice>
      </div>
    </fieldset>
  )
}
