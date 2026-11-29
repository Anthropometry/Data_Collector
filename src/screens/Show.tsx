/**
 * F9d Show the participant (specs/F9-practice-set2.md): after the last view, one screen for the
 * participant with their measurements (in the collector's unit), the three face-hidden photos and the
 * three outlines. It opens at most twice. Close and save locks the record: after it, nothing of the
 * participant can be viewed on this phone. Works offline; the phone counts and the server checks.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, ErrorText, ModeBanner, Page, Title } from '../components/ui'
import { StepBar } from '../components/StepBar'
import { CATALOGUE, EIGHTHS, showCm, type Unit } from '../lib/measurements'
import type { CloseResult, OpenResult, ShowCard } from '../lib/showQueue'
import type { QueuedView } from '../lib/viewQueue'
import { VIEWS, type ViewName } from '../lib/set2/framing'
import { entryTenths } from './Measure'

export interface ShowContentData {
  card: ShowCard | null
  views: Partial<Record<ViewName, QueuedView>>
}

export interface ShowFlowProps {
  /** The collector's tape unit (Settings). */
  unit: Unit
  /** Openings left (0–2), counting this phone and the server. */
  left: number
  /** Front, side and back saved (on this phone or the server). */
  viewsReady: boolean
  open: () => Promise<OpenResult>
  load: () => Promise<ShowContentData | null>
  close: () => Promise<CloseResult>
  onDone: () => void
  onLater: () => void
  /** Take the missing views. */
  onPhotos?: () => void
}

const TITLE: Record<ViewName, string> = { front: 'Front', side: 'Side', back: 'Back' }

/** Tenths of a cm in the collector's unit: "87.3 cm", or inches to the nearest eighth "34 ⅜ in". */
export function showInUnit(tenths: number, unit: Unit): string {
  if (unit === 'cm') return showCm(tenths)
  const eighths = Math.round((tenths / 10 / 2.54) * 8)
  const whole = Math.floor(eighths / 8)
  const rest = eighths % 8
  return `${whole}${rest ? ` ${EIGHTHS[rest].glyph}` : ''} in`
}

/** The measurement lines for the participant: taken ones with their value, skipped ones as "not taken". */
export function cardLines(card: ShowCard, unit: Unit): { label: string; value: string }[] {
  const lines: { label: string; value: string }[] = []
  for (const d of CATALOGUE) {
    const e = card.entries[d.code]
    if (!e) continue
    const t = entryTenths(e)
    lines.push({ label: d.label, value: t === null ? 'not taken' : showInUnit(t, unit) })
  }
  if (card.weight) lines.push({ label: 'Weight', value: card.weight.kg === null ? 'not taken' : `${card.weight.kg.toFixed(1)} kg` })
  return lines
}

type Step = 'menu' | 'showing' | 'closed'
type Urls = Partial<Record<ViewName, { photo: string; mask: string }>>

/** Picture links for the three views; made only while the participant is looking, then freed. */
function makeUrls(content: ShowContentData | null): Urls {
  const out: Urls = {}
  if (!content || typeof URL.createObjectURL !== 'function') return out
  for (const v of VIEWS) {
    const q = content.views[v]
    if (!q) continue
    out[v] = {
      photo: URL.createObjectURL(new Blob([q.photo as BlobPart], { type: 'image/jpeg' })),
      mask: URL.createObjectURL(new Blob([q.mask as BlobPart], { type: 'image/png' })),
    }
  }
  return out
}
function freeUrls(u: Urls) {
  if (typeof URL.revokeObjectURL !== 'function') return
  for (const x of Object.values(u)) {
    URL.revokeObjectURL(x.photo)
    URL.revokeObjectURL(x.mask)
  }
}

export function ShowFlow({ unit, left, viewsReady, open, load, close, onDone, onLater, onPhotos }: ShowFlowProps) {
  const [step, setStep] = useState<Step>('menu')
  const [leftNow, setLeftNow] = useState(left)
  const [content, setContent] = useState<ShowContentData | null>(null)
  const [urls, setUrls] = useState<Urls>({})
  const urlsNow = useRef<Urls>({})
  const setPictures = (u: Urls) => {
    freeUrls(urlsNow.current)
    urlsNow.current = u
    setUrls(u)
  }
  useEffect(() => () => freeUrls(urlsNow.current), [])
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function show() {
    setError('')
    setBusy(true)
    try {
      const r = await open()
      if (r === 'limit') {
        setLeftNow(0)
        return setError('Already shown twice. Close and save now.')
      }
      if (r === 'closed') return setStep('closed')
      setLeftNow((n) => Math.max(0, n - 1))
      const c = await load()
      setContent(c)
      setPictures(makeUrls(c))
      setStep('showing')
    } catch {
      setError('Could not open on this phone. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function closeIt() {
    if (!confirm) return setConfirm(true)
    setError('')
    setBusy(true)
    try {
      const r = await close()
      if (r === 'views_needed') return setError('Front, side and back are needed before Close and save.')
      setContent(null)
      setPictures({})
      setStep('closed')
    } catch {
      setError('Could not save on this phone. Try again.')
    } finally {
      setBusy(false)
      setConfirm(false)
    }
  }

  return (
    <Page>
      <ModeBanner real={false} />
      <StepBar at={step === 'closed' ? 'done' : 'show'} />
      <ErrorText>{error}</ErrorText>

      {step === 'menu' && (
        <>
          <Title>Show the participant</Title>
          <p>Let the participant see their measurements, their three photos (face covered) and their body outlines.</p>
          <p role="status" className="rounded-lg bg-white p-3 font-semibold">
            {leftNow === 2 ? 'Can be opened 2 times.' : leftNow === 1 ? 'Can be opened 1 more time.' : 'Already shown twice.'}
          </p>
          {!viewsReady && (
            <p role="note" className="rounded-lg bg-amber-50 p-3">
              Front, side and back are needed first.
            </p>
          )}
          {!viewsReady && onPhotos && <Button onClick={onPhotos}>Photos</Button>}
          <Button disabled={!viewsReady || leftNow <= 0 || busy} onClick={() => void show()}>
            Show the participant
          </Button>
          <Button variant={confirm ? 'danger' : 'secondary'} disabled={!viewsReady || busy} onClick={() => void closeIt()}>
            {confirm ? 'Tap again: Close and save' : 'Close and save'}
          </Button>
          {confirm && (
            <p role="note" className="rounded-lg bg-amber-50 p-3">
              After Close and save, the photos, outlines and measurements can&apos;t be seen again on this phone.
            </p>
          )}
          <Button variant="secondary" onClick={onLater}>
            Later
          </Button>
        </>
      )}

      {step === 'showing' && (
        <>
          <Title>Your record</Title>
          <ShowContent content={content} urls={urls} unit={unit} />
          <Button
            onClick={() => {
              setContent(null)
              setPictures({})
              setStep('menu')
            }}
          >
            Done showing
          </Button>
        </>
      )}

      {step === 'closed' && (
        <>
          <Title>Closed and saved</Title>
          <p role="status" className="rounded-lg bg-white p-3">
            This participant is done. Everything is sent when the phone is online, then removed from this phone.
          </p>
          <Button onClick={onDone}>Back to list</Button>
        </>
      )}
    </Page>
  )
}

function ShowContent({ content, urls, unit }: { content: ShowContentData | null; urls: Urls; unit: Unit }) {
  const lines = useMemo(() => (content?.card ? cardLines(content.card, unit) : []), [content, unit])
  return (
    <>
      <section aria-label="Measurements" className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Measurements</h2>
        {lines.length === 0 ? (
          <p className="text-slate-600">The measurements are not on this phone.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {lines.map((l) => (
              <li key={l.label} className="flex justify-between rounded-lg bg-white p-3">
                <span>{l.label}</span>
                <span className="font-semibold">{l.value}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label="Photos and outlines" className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Photos and outlines</h2>
        {VIEWS.map((v) => (
          <ViewPair key={v} name={v} urls={urls[v]} />
        ))}
      </section>
    </>
  )
}

function ViewPair({ name, urls }: { name: ViewName; urls: { photo: string; mask: string } | undefined }) {
  return (
    <figure aria-label={TITLE[name]}>
      <figcaption className="mb-1 font-semibold">{TITLE[name]}</figcaption>
      {!urls ? (
        <p className="text-slate-600">Not on this phone.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <img src={urls.photo} alt={`${TITLE[name]} photo, face covered`} className="w-full rounded-lg" />
          <img src={urls.mask} alt={`${TITLE[name]} outline`} className="w-full rounded-lg bg-black" />
        </div>
      )}
    </figure>
  )
}
