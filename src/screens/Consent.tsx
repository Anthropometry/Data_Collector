/**
 * F4: new participant → consent → receipt code. Practice Set 2 (F9): adults only; the under-18 path
 * (guardian consent, child assent) is not in this app.
 * Consent comes before any measurement or photo (POLICY §10). After saving, the name and signature
 * are never shown again; they go to the offline queue and leave the phone once the server confirms.
 */
import { useState, type ComponentType } from 'react'
import type { ConsentText } from '../lib/consentText'
import type { ConsentJob, SignatureSlot } from '../lib/consentQueue'
import type { AgeGroup } from '../lib/practice'
import { formatReceipt, newReceiptCode } from '../lib/receipt'
import { SignaturePad, type PadProps } from '../components/SignaturePad'
import { Button, ErrorText, Field, ModeBanner, Page, Title } from '../components/ui'
import { StepBar } from '../components/StepBar'

export interface ConsentFlowProps {
  isPractice: boolean
  text: ConsentText
  collectorId: string
  /** Keep the job on the phone (and try to send it). */
  onSave: (job: ConsentJob) => Promise<void>
  onDone: () => void
  onBack: () => void
  /** F5: start measuring this participant straight after consent. */
  onMeasure?: (m: { participantId: string; isPractice: boolean; ageGroup: AgeGroup; intimateOk: boolean; weightOk: boolean }) => void
  Pad?: ComponentType<PadProps>
  newId?: () => string
  newReceipt?: () => string
  now?: () => Date
}

type Step = 'consent' | 'receipt'

interface Agreement {
  /** The participant's name. */
  name: string
  data: boolean
  photos: boolean
  /** Optional (F5): the more personal measurements. */
  intimate: boolean
  /** Optional (F5 Amendment A): weight. */
  weight: boolean
  signature: Uint8Array | null
}

const EMPTY: Agreement = { name: '', data: false, photos: false, intimate: false, weight: false, signature: null }

function Tick({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: string }) {
  return (
    <label className={`flex items-start gap-3 rounded-xl border-2 p-3 ${checked ? 'border-brand bg-accent' : 'border-slate-300 bg-white'}`}>
      <input type="checkbox" className="mt-1 h-6 w-6 shrink-0" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  )
}

export function ConsentFlow(p: ConsentFlowProps) {
  const Pad = p.Pad ?? SignaturePad
  const [step, setStep] = useState<Step>('consent')
  const [agree, setAgree] = useState<Agreement>(EMPTY)
  const [receipt] = useState(() => (p.newReceipt ?? newReceiptCode)())
  const [participantId] = useState(() => (p.newId ?? (() => crypto.randomUUID()))())
  const [busy, setBusy] = useState(false)
  const [savedIntimate, setSavedIntimate] = useState(false)
  const [savedWeight, setSavedWeight] = useState(false)
  const [error, setError] = useState('')
  const now = p.now ?? (() => new Date())

  // F9: adults only. The age group is fixed; there is no way to start the under-18 path.
  const age: AgeGroup = 'adult'
  const forChild = false
  const name = agree.name.trim()
  const okName = (n: string) => n.length >= 1 && n.length <= 200
  const missing = [
    !agree.data && 'tick the measurements box',
    !agree.photos && 'tick the photos box',
    !okName(name) && 'type the name',
    agree.signature === null && 'sign in the box',
  ].filter((m): m is string => typeof m === 'string')
  const ready = missing.length === 0

  async function save() {
    setBusy(true)
    setError('')
    const signatures: Partial<Record<SignatureSlot, Uint8Array>> = { participant: agree.signature! }
    const at = now().toISOString()
    const job: ConsentJob = {
      participantId,
      collectorId: p.collectorId,
      createdAt: at,
      isPractice: p.isPractice,
      ageGroup: age,
      receiptCode: receipt,
      rejected: false,
      consent: {
        participantName: name,
        guardianName: null,
        language: 'en',
        consentVersion: p.text.version,
        childAssent: null,
        agreedIntimate: agree.intimate,
        agreedWeight: agree.weight,
        signedAt: at,
      },
      signatures,
      done: { participant: false, consent: false, signatures: [] },
    }
    try {
      await p.onSave(job)
      setSavedIntimate(agree.intimate)
      setSavedWeight(agree.weight)
      // Forget the name and signature on this screen straight away.
      setAgree(EMPTY)
      setStep('receipt')
    } catch {
      setError('Could not save on this phone. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page>
      <ModeBanner real={!p.isPractice} />
      <StepBar at="consent" />
      <ErrorText>{error}</ErrorText>

      {step === 'consent' && (
        <>
          <Title>Consent</Title>
          <p className="text-sm text-slate-600">For adults (18 or older) only. Read this out, or let them read it.</p>
          <p className="text-sm text-slate-600">Consent is in English for now. French and Twi come once translated.</p>
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4 text-lg leading-relaxed">
            {p.text.body(forChild).map((para) => (
              <p key={para}>{para}</p>
            ))}
          </div>
          <Tick checked={agree.data} onChange={(v) => setAgree((a) => ({ ...a, data: v }))}>
            {p.text.tickData(forChild)}
          </Tick>
          <Tick checked={agree.photos} onChange={(v) => setAgree((a) => ({ ...a, photos: v }))}>
            {p.text.tickPhotos(forChild)}
          </Tick>
          <Tick checked={agree.intimate} onChange={(v) => setAgree((a) => ({ ...a, intimate: v }))}>
            {p.text.tickIntimate(forChild)}
          </Tick>
          <Tick checked={agree.weight} onChange={(v) => setAgree((a) => ({ ...a, weight: v }))}>
            {p.text.tickWeight(forChild)}
          </Tick>
          <Field
            label="Participant's name"
            value={agree.name}
            maxLength={200}
            autoComplete="off"
            onChange={(e) => setAgree((a) => ({ ...a, name: e.target.value }))}
          />
          <Pad
            label="Participant's signature"
            onChange={(png) => setAgree((a) => ({ ...a, signature: png }))}
          />
          {!ready && (
            <p role="status" className="rounded-lg bg-amber-50 p-3 text-amber-950">
              Still needed: {missing.join(', ')}.
            </p>
          )}
          <Button disabled={!ready || busy} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save consent'}
          </Button>
          <Button variant="secondary" onClick={p.onBack}>
            Back to Home
          </Button>
        </>
      )}

      {step === 'receipt' && (
        <>
          <Title>Consent saved</Title>
          <div role="status" className="rounded-xl bg-emerald-50 p-4 text-center">
            <p>Receipt code</p>
            <p className="mt-1 font-mono text-4xl font-bold tracking-widest">{formatReceipt(receipt)}</p>
          </div>
          <p>
            Write this code on a slip for the participant. They give it to the project lead to see or withdraw their
            data at any time.
          </p>
          {p.onMeasure ? (
            <Button
              onClick={() =>
                p.onMeasure!({ participantId, isPractice: p.isPractice, ageGroup: age, intimateOk: savedIntimate, weightOk: savedWeight })
              }
            >
              Start measurements
            </Button>
          ) : null}
          <Button variant={p.onMeasure ? 'secondary' : 'primary'} onClick={p.onDone}>
            {p.onMeasure ? 'Measure later' : 'Done'}
          </Button>
        </>
      )}

    </Page>
  )
}
