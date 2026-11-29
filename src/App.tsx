import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import {
  loadCachedProfile,
  readJson,
  saveCachedProfile,
  scopedStore,
  screenFor,
  writeJson,
  type KeyValueStore,
  type Profile,
} from './lib/profile'
import type { AuthClient } from './lib/auth'
import {
  createInvite,
  createMyInvite,
  decideCollector,
  fetchOwnProfile,
  listCollectors,
  listInvites,
  listMyInvites,
  revokeInvite,
  revokeMyInvite,
  showInvite,
} from './data/collectors'
import {
  deletePractice,
  fetchGate,
  insertPractice,
  listPhoneChecks,
  saveDeviceCheck,
  saveSettingsRemote,
} from './data/fieldwork'
import { flushSettings, loadPendingSettings, saveSettings, withSettings, type Settings } from './lib/settings'
import { flushPractice, loadWaiting, mergePractice, practiceLabel, removePractice, type PracticeApi } from './lib/practice'
import { runPhoneCheck, type PhoneCheckResult } from './lib/phonecheck'
import type { ShareEnv } from './lib/invite'
import { browserCheckEnv } from './browserEnv'
import { Invite, type InviteApi } from './screens/Invite'
import { InstallArea } from './components/InstallArea'
import { Page, Title } from './components/ui'
import { Join } from './screens/Join'
import { SignIn } from './screens/SignIn'
import { Admin, type AdminApi } from './screens/Admin'
import { SettingsScreen } from './screens/Settings'
import { PhoneCheck } from './screens/PhoneCheck'
import { PracticeList } from './screens/Practice'
import { ConsentFlow } from './screens/Consent'
import { MeasureFlow, type MeasureStore } from './screens/Measure'
import { fetchEntries, measureApi } from './data/measure'
import {
  finishDraft,
  flushMeasurements,
  loadDraft,
  saveAbout as saveAboutLocal,
  saveEntry as saveEntryLocal,
  saveWeightLocal,
  saveToldHeightLocal,
  saveToldWeightLocal,
  startDraft,
  type MeasureDraft,
} from './lib/measureQueue'
import { consentApi, listMine, previewWithdraw, withdraw } from './data/consent'
import { photoApi } from './data/photos'
import { loadProgress } from './data/progress'
import { flushPhotos } from './lib/photoQueue'
import { viewApi } from './data/views'
import { flushViews, saveView, viewsOnPhone } from './lib/viewQueue'
import type { ViewName } from './lib/set2/framing'
import { ViewFlow } from './screens/Views'
import { ShowFlow } from './screens/Show'
import { showApi } from './data/shows'
import { closeShow, flushShows, keepCard, loadShow, openShow, showContent, showsLeft, showsOnPhone, type ServerShow } from './lib/showQueue'
import { entryTenths } from './screens/Measure'
import { browserCameraEnv } from './cameraEnv'
import { consentText } from './lib/consentText'
import { FieldDb, flushConsents, saveJob, waitingJobs, type ConsentJob } from './lib/consentQueue'
import type { PracticeRow } from './lib/practice'
import { useBackButton } from './lib/backButton'
import { createSender, issueReporter, keepDataOnPhone, syncSummary } from './lib/sync'
import { applyUpdate, isUpdateReady, onUpdateChange } from './lib/update'
import { SyncScreen } from './screens/Sync'
import { Home, Inactive, RealComingSoon, Waiting, Welcome } from './screens/Status'

/** Where the phone's Back goes from each screen (see src/lib/backButton.ts). */
export function parentView(v: View): View {
  return v === 'measure' || v === 'photos' || v === 'show' ? 'practice-list' : 'main'
}

export type View =
  | 'main'
  | 'join'
  | 'signin'
  | 'admin'
  | 'invite'
  | 'settings'
  | 'check'
  | 'practice-new'
  | 'practice-list'
  | 'real'
  | 'measure'
  | 'photos'
  | 'show'
  | 'sync'

export interface AppViewProps {
  profile: Profile | null
  view: View
  online: boolean
  setView: (v: View) => void
  onAuthChanged: () => void
  onSignOut: () => void
  /** F2/F3 facts shown on Home. */
  collectionOpen?: boolean
  waiting?: number
  stuck?: number
  updateReady?: boolean
  onUpdate?: () => void
  lastCheck?: { passed: boolean; checkedAt: string } | null
  join: ReactNode
  signIn: ReactNode
  admin: ReactNode
  invite: ReactNode
  install: ReactNode
  setup?: ReactNode
  settings?: ReactNode
  check?: ReactNode
  practiceNew?: ReactNode
  practiceList?: ReactNode
  /** F4: the real-participant flow (only reachable once collection is open). */
  real?: ReactNode
  /** F5: measuring one participant. */
  measure?: ReactNode
  /** F6: photos of one participant. */
  photos?: ReactNode
  /** F7: waiting to send. */
  sync?: ReactNode
  /** F9d: Show the participant / Close and save. */
  show?: ReactNode
}

/** Pure routing: which screen for this profile and view (tested on its own). */
export function AppView(p: AppViewProps) {
  const screen = screenFor(p.profile)
  if (screen === 'welcome') {
    if (p.view === 'join') return <>{p.join}</>
    if (p.view === 'signin') return <>{p.signIn}</>
    return <Welcome onSignIn={() => p.setView('signin')} onJoin={() => p.setView('join')} install={p.install} />
  }
  if (screen === 'waiting')
    return <Waiting profile={p.profile!} online={p.online} onCheck={p.onAuthChanged} onSignOut={p.onSignOut} />
  if (screen === 'inactive') return <Inactive onSignOut={p.onSignOut} />
  if (screen === 'setup') return <>{p.setup}</>
  const open = p.collectionOpen === true
  if (p.view === 'admin' && p.profile!.role === 'admin') return <>{p.admin}</>
  if (p.view === 'invite') return <>{p.invite}</>
  if (p.view === 'settings') return <>{p.settings}</>
  if (p.view === 'check') return <>{p.check}</>
  if (p.view === 'practice-new') return <>{p.practiceNew}</>
  if (p.view === 'practice-list') return <>{p.practiceList}</>
  if (p.view === 'measure' && p.measure) return <>{p.measure}</>
  if (p.view === 'photos' && p.photos) return <>{p.photos}</>
  if (p.view === 'show' && p.show) return <>{p.show}</>
  if (p.view === 'sync' && p.sync) return <>{p.sync}</>
  if (p.view === 'real' && open) return <>{p.real ?? <RealComingSoon onBack={() => p.setView('main')} />}</>
  return (
    <Home
      profile={p.profile!}
      online={p.online}
      collectionOpen={open}
      waiting={p.waiting ?? 0}
      lastCheck={p.lastCheck ?? null}
      onPracticeNew={() => p.setView('practice-new')}
      onPracticeList={() => p.setView('practice-list')}
      onRealNew={() => p.setView('real')}
      onCheck={() => p.setView('check')}
      onSettings={() => p.setView('settings')}
      onAdmin={() => p.setView('admin')}
      onInvite={() => p.setView('invite')}
      onSignOut={p.onSignOut}
      install={p.install}
      stuck={p.stuck ?? 0}
      onSync={() => p.setView('sync')}
      updateReady={p.updateReady}
      onUpdate={p.onUpdate}
    />
  )
}

// Created once: the Supabase client never changes, so screens load their lists once.
const db = supabase as SupabaseClient
const inviteApi: InviteApi | null = supabase
  ? {
      list: () => listMyInvites(db),
      create: () => createMyInvite(db),
      revoke: (id) => revokeMyInvite(db, id),
    }
  : null

const adminApi: AdminApi | null = supabase
  ? {
      listCollectors: () => listCollectors(db),
      decide: (id, d) => decideCollector(db, id, d),
      listInvites: () => listInvites(db),
      createInvite: (label, uses, days) => createInvite(db, label, uses, days),
      showInvite: (id) => showInvite(db, id),
      revokeInvite: (id) => revokeInvite(db, id),
      listPhoneChecks: () => listPhoneChecks(db),
      previewWithdraw: (r) => previewWithdraw(db, r),
      withdraw: (r) => withdraw(db, r),
      loadProgress: (p) => loadProgress(db, p),
    }
  : null

const sendConsent = supabase ? consentApi(db) : null
const sendMeasure = supabase ? measureApi(db) : null
// Photos made by the old (main app) camera before F9, still on a phone, are sent as before.
const sendPhotos = supabase ? photoApi(db) : null
const sendViews = supabase ? viewApi(db) : null
const sendShows = supabase ? showApi(db) : null
const cameraEnv = browserCameraEnv()

/** IndexedDB can be missing (private browsing, very old phones): the phone check reports it. */
const fieldDb: FieldDb | null = (() => {
  try {
    return typeof indexedDB !== 'undefined' ? new FieldDb() : null
  } catch {
    return null
  }
})()

/** A job still on the phone, shown in the list without its name. */
const jobRow = (j: ConsentJob): PracticeRow => ({
  id: j.participantId,
  practiceNo: null,
  ageGroup: j.ageGroup,
  status: j.rejected ? 'rejected' : 'draft',
  createdAt: j.createdAt,
  waiting: true,
  receiptCode: j.rejected ? null : j.receiptCode,
  hasConsent: false,
  intimateOk: j.consent?.agreedIntimate === true,
  weightOk: j.consent?.agreedWeight === true,
})

const practiceApi: PracticeApi = {
  insert: (p) => insertPractice(db, p),
  remove: (id) => deletePractice(db, id),
}

const shareEnv: ShareEnv = {
  share: typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? (d) => navigator.share(d) : undefined,
  copy: typeof navigator !== 'undefined' && navigator.clipboard ? (t) => navigator.clipboard.writeText(t) : undefined,
}

const storage: KeyValueStore | undefined = (() => {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
})()

const OPEN_KEY = 'anthro-collect.collection-open.v1'
const VERSION_KEY = 'anthro-collect.consent-version.v1'
const LAST_CHECK = 'anthro-collect.last-check.v1'
/** F7: when everything waiting was last sent (per collector). */
const LAST_SENT = 'anthro-collect.last-sent.v1'
const CHECK_PENDING = 'anthro-collect.check-pending.v1'

/** Everything waiting on this phone for one collector: settings, practice records, a phone check. */
function waitingCount(store: KeyValueStore | undefined): number {
  return (
    (loadPendingSettings(store) ? 1 : 0) +
    loadWaiting(store).length +
    (readJson<PhoneCheckResult | null>(store, CHECK_PENDING, null) ? 1 : 0)
  )
}

async function flushCheck(store: KeyValueStore | undefined): Promise<boolean> {
  const pending = readJson<PhoneCheckResult | null>(store, CHECK_PENDING, null)
  if (!pending) return true
  try {
    await saveDeviceCheck(db, pending)
    writeJson(store, CHECK_PENDING, null)
    return true
  } catch {
    return false
  }
}

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(() => loadCachedProfile(storage))
  const [view, setView] = useState<View>('main')
  useBackButton(view, setView, parentView, 'main')
  const [online, setOnline] = useState(navigator.onLine)
  const [collectionOpen, setCollectionOpen] = useState(() => readJson<boolean>(storage, OPEN_KEY, false) === true)
  const [consentVersion, setConsentVersion] = useState<string | null>(() => readJson<string | null>(storage, VERSION_KEY, null))
  const [queued, setQueued] = useState(0)
  const [stuck, setStuck] = useState(0)
  const updateReady = useSyncExternalStore(onUpdateChange, isUpdateReady, () => false)
  /** F7: who is sending, and the one sender (set below; used by loadProfile too). */
  const collectorRef = useRef<string | null>(null)
  const senderRef = useRef<ReturnType<typeof createSender> | null>(null)
  const [tick, setTick] = useState(0)
  const bump = useCallback(() => setTick((t) => t + 1), [])

  const mine = useMemo(() => (profile ? scopedStore(storage, profile.id) : undefined), [profile])


  /** Latest profile from the server, null when signed out, or 'keep' (offline / server trouble). */
  const loadProfile = useCallback(async (): Promise<
    { profile: Profile | null; gate: { open: boolean; consentVersion: string | null } | null } | 'keep'
  > => {
    if (!supabase) return 'keep'
    const { data } = await supabase.auth.getSession()
    if (!data.session) {
      // Only forget the collector when we know they are signed out (not merely offline).
      return navigator.onLine ? { profile: null, gate: null } : 'keep'
    }
    try {
      const p = await fetchOwnProfile(supabase)
      if (p && p.status === 'approved') {
        // Send what waited on this phone first, then read the latest.
        const store = scopedStore(storage, p.id)
        await flushSettings(store, (s) => saveSettingsRemote(db, p.id, s))
        await flushPractice(store, practiceApi)
        await flushCheck(store)
        // F7: consents → measurements → photos, through the one sender (never two sends at once).
        collectorRef.current = p.id
        await senderRef.current?.request()
        const gate = await fetchGate(db).catch(() => null)
        return { profile: withSettings(p, loadPendingSettings(store)), gate }
      }
      return { profile: p, gate: null }
    } catch {
      return 'keep'
    }
  }, [])

  const refresh = useCallback(() => {
    void loadProfile().then((r) => {
      if (r === 'keep') return
      setProfile(r.profile)
      saveCachedProfile(storage, r.profile)
      if (r.gate) {
        setCollectionOpen(r.gate.open)
        setConsentVersion(r.gate.consentVersion)
        writeJson(storage, OPEN_KEY, r.gate.open)
        writeJson(storage, VERSION_KEY, r.gate.consentVersion)
      }
      bump()
    })
  }, [loadProfile, bump])

  useEffect(() => {
    const up = () => {
      setOnline(true)
      refresh()
    }
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    refresh()
    const sub = supabase?.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        setProfile(null)
        saveCachedProfile(storage, null)
      }
    })
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
      sub?.data.subscription.unsubscribe()
    }
  }, [refresh])

  const afterAuth = useCallback(() => {
    setView('main')
    refresh()
  }, [refresh])

  const signOut = useCallback(async () => {
    // Anything still waiting stays on this phone under this collector's id, for their next sign-in.
    setProfile(null)
    saveCachedProfile(storage, null)
    setView('main')
    await supabase?.auth.signOut().catch(() => undefined)
  }, [])

  const onSaveSettings = useCallback(
    async (s: Settings) => {
      if (!profile) return 'waiting' as const
      const result = await saveSettings(mine, s, (x) => saveSettingsRemote(db, profile.id, x))
      const next = withSettings(profile, s)
      setProfile(next)
      saveCachedProfile(storage, next)
      bump()
      return result
    },
    [profile, mine, bump],
  )

  const practiceLoad = useCallback(async () => {
    if (!profile) return []
    const server = await listMine(db, true).catch(() => [])
    const jobs = fieldDb ? (await waitingJobs(fieldDb, profile.id).catch(() => [])).filter((j) => j.isPractice) : []
    const known = new Set(server.map((r) => r.id))
    // Photos finished on this phone and still waiting to send count as done here.
    const doneHere = fieldDb ? new Set((await fieldDb.photoDone.where('collectorId').equals(profile.id).toArray().catch(() => [])).map((d) => d.participantId)) : new Set<string>()
    for (const r of server) if (doneHere.has(r.id)) r.photosDone = true
    // F9: all three views on this phone (waiting to send) count as done here too. Views already sent
    // (kept only to show the participant) are counted by the server.
    if (fieldDb) {
      const views = await fieldDb.views.where('collectorId').equals(profile.id).toArray().catch(() => [])
      const count = new Map<string, number>()
      for (const v of views) if (!v.rowSent) count.set(v.participantId, (count.get(v.participantId) ?? 0) + 1)
      for (const r of server) if ((count.get(r.id) ?? 0) + (r.viewsDone ?? 0) >= 3) r.photosDone = true
      // F9d: openings and closes made on this phone, not sent yet.
      const shows = await showsOnPhone(fieldDb, profile.id).catch(() => new Map())
      for (const r of server) {
        const s = shows.get(r.id)
        if (!s) continue
        r.shownCount = Math.max(r.shownCount ?? 0, s.shownCount)
        if (s.closedAt) r.closed = true
      }
    }
    // F7: anything of this participant still on the phone (measurements, photos) shows as waiting.
    const onPhone = fieldDb ? new Set((await syncSummary(fieldDb, profile.id).catch(() => null))?.participants.map((x) => x.participantId) ?? []) : new Set<string>()
    for (const r of server) if (onPhone.has(r.id)) r.waiting = true
    return mergePractice([...server, ...jobs.filter((j) => !known.has(j.participantId)).map(jobRow)], loadWaiting(mine))
  }, [mine, profile])

  // Consents waiting on this phone (IndexedDB is async, so it is counted in the background).
  useEffect(() => {
    let alive = true
    if (fieldDb && profile) {
      void syncSummary(fieldDb, profile.id)
        .then((s) => {
          if (!alive) return
          setQueued(s.consents + s.measurements + s.photos + s.shows)
          setStuck(s.stuck)
        })
        .catch(() => undefined)
    }
    return () => {
      alive = false
    }
  }, [profile, tick])

  // F5: the participant being measured, and how its changes are kept and sent.
  const [measuring, setMeasuring] = useState<MeasureDraft | null>(null)
  // F7: the one sender. Consents → measurements → photos; a participant whose consent (or
  // measurements) has not arrived is left for later without counting as a failure. Retries by itself
  // while online (src/lib/sync.ts).
  useEffect(() => {
    const sender = createSender({
        isOnline: () => navigator.onLine,
        setTimer: (fn, ms) => setTimeout(fn, ms),
        clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
        run: async () => {
          const id = collectorRef.current
          if (!fieldDb || !id) return true
          const report = issueReporter(fieldDb, id)
          if (sendConsent) await flushConsents(fieldDb, id, sendConsent, report)
          const noConsent = new Set((await waitingJobs(fieldDb, id)).map((j) => j.participantId))
          if (sendMeasure) await flushMeasurements(fieldDb, id, sendMeasure, report, noConsent)
          const notMeasured = new Set([...noConsent, ...(await fieldDb.ops.where('collectorId').equals(id).toArray()).map((o) => o.participantId)])
          if (sendPhotos) await flushPhotos(fieldDb, id, sendPhotos, report, notMeasured)
          if (sendViews) await flushViews(fieldDb, id, sendViews, report, notMeasured)
          if (sendShows) await flushShows(fieldDb, id, sendShows, report, notMeasured)
          const left = await syncSummary(fieldDb, id)
          return left.consents + left.measurements + left.photos + left.shows === 0
        },
        onRound: (allSent) => {
          if (allSent && collectorRef.current) writeJson(scopedStore(storage, collectorRef.current), LAST_SENT, new Date().toISOString())
          bump()
        },
      })
    senderRef.current = sender
    return () => {
      sender.stop()
      if (senderRef.current === sender) senderRef.current = null
    }
  }, [bump])
  useEffect(() => {
    collectorRef.current = profile?.id ?? null
    // F7: ask the phone to keep the app's data (not cleared when space runs low).
    if (profile?.status === 'approved') void keepDataOnPhone(navigator.storage)
  }, [profile])
  const sendAll = useCallback(
    (collectorId: string) => {
      collectorRef.current = collectorId
      void senderRef.current?.request()
    },
    [],
  )
  // F9d: once measuring is finished, keep a copy for Show the participant (measurements leave the
  // phone as soon as they are sent).
  const keepForShow = useCallback(async (d: MeasureDraft) => {
    if (d.finishedAt && fieldDb) await keepCard(fieldDb, d).catch(() => undefined)
    return d
  }, [])
  const measureStore: MeasureStore = useMemo(
    () => ({
      about: async (d, a) => {
        const next = await saveAboutLocal(fieldDb!, d, a)
        await keepForShow(next)
        bump()
        sendAll(d.collectorId)
        return next
      },
      entry: async (d, e) => {
        const next = await saveEntryLocal(fieldDb!, d, e)
        await keepForShow(next)
        bump()
        sendAll(d.collectorId)
        return next
      },
      finish: async (d) => {
        const next = await finishDraft(fieldDb!, d, new Date().toISOString())
        await keepForShow(next)
        bump()
        sendAll(d.collectorId)
        return next
      },
      weight: async (d, w) => {
        const next = await saveWeightLocal(fieldDb!, d, w)
        await keepForShow(next)
        bump()
        sendAll(d.collectorId)
        return next
      },
      toldHeight: async (d, typed, unit) => {
        const next = await saveToldHeightLocal(fieldDb!, d, typed, unit)
        await keepForShow(next)
        bump()
        sendAll(d.collectorId)
        return next
      },
      toldWeight: async (d, kg) => {
        const next = await saveToldWeightLocal(fieldDb!, d, kg)
        await keepForShow(next)
        bump()
        sendAll(d.collectorId)
        return next
      },
    }),
    [bump, sendAll, keepForShow],
  )
  const openMeasure = useCallback(
    async (
      m: { participantId: string; isPractice: boolean; ageGroup: 'adult' | 'child'; intimateOk: boolean; weightOk: boolean },
      fresh = false,
    ) => {
      if (!fieldDb || !profile) return
      // A consent just made: its record started now (the server keeps its own time too).
      if (fresh && !startedAt.current.has(m.participantId)) startedAt.current.set(m.participantId, new Date().toISOString())
      let draft = await loadDraft(fieldDb, m.participantId)
      if (!draft) {
        // Measured before on another visit: start from what the server has (own participants only).
        // Not for a consent just made (nothing on the server), and never waiting long for a bad signal.
        const entries =
          fresh || !navigator.onLine
            ? {}
            : await Promise.race([
                fetchEntries(db, m.participantId).catch(() => ({})),
                new Promise<Record<string, never>>((resolve) => setTimeout(() => resolve({}), 4000)),
              ])
        draft = await startDraft(fieldDb, { ...m, collectorId: profile.id, entries })
      }
      setMeasuring(draft)
      setView('measure')
    },
    [profile],
  )

  // F9: the participant being photographed (front, side, back), with the typed height for the A4 check.
  const [photographing, setPhotographing] = useState<{
    participantId: string
    fromFinish: boolean
    saved: ViewName[]
    typedHeightCm: number | null
    consentAt: string | null
  } | null>(null)
  // F10: when each participant's record was started (consent), for the gallery photo date check.
  const startedAt = useRef(new Map<string, string>())
  const openPhotos = useCallback(async (p: { participantId: string; createdAt?: string }, fromFinish: boolean) => {
    const draft = fieldDb ? await fieldDb.drafts.get(p.participantId).catch(() => undefined) : undefined
    const t = entryTenths(draft?.entries.height)
    const saved = fieldDb ? await viewsOnPhone(fieldDb, p.participantId).catch(() => []) : []
    const job = fieldDb ? await fieldDb.jobs.get(p.participantId).catch(() => undefined) : undefined
    const consentAt = p.createdAt ?? job?.createdAt ?? startedAt.current.get(p.participantId) ?? null
    setPhotographing({ participantId: p.participantId, fromFinish, saved, typedHeightCm: t === null ? null : t / 10, consentAt })
    setView('photos')
  }, [])

  // F9d: Show the participant / Close and save. `server` is what the list last read (unknown right
  // after the camera); the phone's own count is added in showQueue.
  const [showing, setShowing] = useState<{ participantId: string; server?: ServerShow; viewsOnServer: number; left: number; viewsReady: boolean } | null>(null)
  const openShowScreen = useCallback(async (participantId: string, server?: ServerShow, viewsOnServer = 0) => {
    if (!fieldDb) return
    const rec = await loadShow(fieldDb, participantId).catch(() => undefined)
    const here = await fieldDb.views.where('participantId').equals(participantId).toArray().catch(() => [])
    const unsent = here.filter((v) => !v.rowSent).length
    setShowing({
      participantId,
      server,
      viewsOnServer,
      left: showsLeft(rec, server),
      viewsReady: Math.max(here.length, unsent + viewsOnServer) >= 3,
    })
    setView('show')
  }, [])

  const saveConsent = useCallback(
    async (job: ConsentJob) => {
      if (!fieldDb) throw new Error('no_offline_storage')
      await saveJob(fieldDb, job)
      bump()
      if (sendConsent) void flushConsents(fieldDb, job.collectorId, sendConsent).then(bump, bump)
    },
    [bump],
  )

  const lastCheck = useMemo(
    () => readJson<{ passed: boolean; checkedAt: string; phoneModel?: string | null } | null>(mine, LAST_CHECK, null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-read after every change (tick)
    [mine, tick],
  )
  const waiting = useMemo(
    () => waitingCount(mine),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-read after every change (tick)
    [mine, tick],
  )

  if (!supabase) {
    return (
      <Page>
        <Title>Anthro Collect</Title>
        <p>The login service is not configured yet.</p>
        <InstallArea />
      </Page>
    )
  }

  const authClient = db as unknown as AuthClient
  const home = () => {
    setView('main')
    bump()
  }
  const settingsValue = profile ? { unit: profile.unit, language: profile.language } : { unit: 'cm' as const, language: 'en' as const }

  return (
    <AppView
      profile={profile}
      view={view}
      online={online}
      setView={setView}
      onAuthChanged={refresh}
      onSignOut={() => void signOut()}
      collectionOpen={collectionOpen}
      waiting={waiting + queued}
      lastCheck={lastCheck}
      join={<Join client={authClient} onJoined={afterAuth} onBack={() => setView('main')} />}
      signIn={<SignIn client={authClient} onSignedIn={afterAuth} onBack={() => setView('main')} />}
      setup={<SettingsScreen first initial={settingsValue} onSave={onSaveSettings} onDone={home} />}
      settings={
        <SettingsScreen first={false} initial={settingsValue} onSave={onSaveSettings} onDone={home} onBack={home} />
      }
      check={
        <PhoneCheck
          run={() => runPhoneCheck(browserCheckEnv())}
          save={async (r) => {
            writeJson(mine, LAST_CHECK, { passed: r.passed, checkedAt: r.checkedAt, phoneModel: r.phoneModel })
            writeJson(mine, CHECK_PENDING, r)
            const sent = await flushCheck(mine)
            bump()
            return sent
          }}
          onBack={home}
        />
      }
      practiceNew={
        profile ? (
          <ConsentFlow
            key={`practice-${view}`}
            isPractice
            text={consentText('practice')!}
            collectorId={profile.id}
            onSave={saveConsent}
            onDone={() => setView('practice-list')}
            onBack={home}
            onMeasure={(m) => void openMeasure(m, true)}
          />
        ) : null
      }
      real={
        profile && consentText(consentVersion) ? (
          <ConsentFlow
            key={`real-${view}`}
            isPractice={false}
            text={consentText(consentVersion)!}
            collectorId={profile.id}
            onSave={saveConsent}
            onDone={home}
            onBack={home}
            onMeasure={(m) => void openMeasure(m, true)}
          />
        ) : undefined
      }
      measure={
        measuring && profile ? (
          <MeasureFlow
            key={measuring.participantId}
            draft={measuring}
            unit={profile.unit}
            store={measureStore}
            onDone={() => void openPhotos({ participantId: measuring.participantId }, true)}
            onBack={() => setView('practice-list')}
          />
        ) : undefined
      }
      stuck={stuck}
      updateReady={updateReady}
      onUpdate={() => void applyUpdate()}
      sync={
        profile && fieldDb ? (
          <SyncScreen
            online={online}
            lastSentAt={readJson<string | null>(mine, LAST_SENT, null)}
            load={async () => {
              const summary = await syncSummary(fieldDb, profile.id)
              const rows = await practiceLoad().catch(() => [])
              const labels = Object.fromEntries(rows.filter((r) => r.practiceNo !== null).map((r) => [r.id, practiceLabel(r.practiceNo)]))
              return { summary, labels }
            }}
            sendNow={async () => {
              collectorRef.current = profile.id
              await senderRef.current?.request()
            }}
            onBack={home}
          />
        ) : undefined
      }
      photos={
        photographing && profile && fieldDb ? (
          <ViewFlow
            key={photographing.participantId}
            env={{ ...cameraEnv, phoneModel: lastCheck?.phoneModel ?? null }}
            fromFinish={photographing.fromFinish}
            saved={photographing.saved}
            typedHeightCm={photographing.typedHeightCm}
            consentAt={photographing.consentAt}
            save={async (shot) => {
              await saveView(fieldDb, { collectorId: profile.id, participantId: photographing.participantId, phoneModel: lastCheck?.phoneModel ?? null }, shot)
              bump()
              sendAll(profile.id)
            }}
            onDone={() => void openShowScreen(photographing.participantId)}
            onLater={() => setView('practice-list')}
          />
        ) : undefined
      }
      show={
        showing && profile && fieldDb ? (
          <ShowFlow
            key={showing.participantId}
            unit={profile.unit}
            left={showing.left}
            viewsReady={showing.viewsReady}
            open={() => openShow(fieldDb, { collectorId: profile.id, participantId: showing.participantId }, showing.server)}
            load={() => showContent(fieldDb, showing.participantId)}
            close={async () => {
              const r = await closeShow(fieldDb, { collectorId: profile.id, participantId: showing.participantId }, new Date().toISOString(), showing.viewsOnServer, showing.server)
              bump()
              sendAll(profile.id)
              return r
            }}
            onDone={() => setView('practice-list')}
            onLater={() => {
              bump()
              sendAll(profile.id)
              setView('practice-list')
            }}
            onPhotos={() => void openPhotos({ participantId: showing.participantId }, false)}
          />
        ) : undefined
      }
      practiceList={
        <PracticeList
          load={practiceLoad}
          remove={async (row) => {
            await removePractice(mine, practiceApi, row)
            bump()
          }}
          onNew={() => setView('practice-new')}
          onBack={home}
          onMeasure={(r) =>
            void openMeasure({
              participantId: r.id,
              isPractice: true,
              ageGroup: r.ageGroup,
              intimateOk: r.intimateOk === true,
              weightOk: r.weightOk === true,
            })
          }
          onPhotos={(r) => void openPhotos({ participantId: r.id, createdAt: r.createdAt }, false)}
          onShow={(r) => void openShowScreen(r.id, { shownCount: r.shownCount ?? 0, closed: r.closed === true }, r.viewsDone ?? 0)}
        />
      }
      admin={
        profile ? (
          <Admin api={adminApi!} myId={profile.id} appUrl={window.location.origin} shareEnv={shareEnv} onBack={home} />
        ) : null
      }
      invite={
        <Invite api={inviteApi!} appUrl={window.location.origin} shareEnv={shareEnv} online={online} onBack={home} />
      }
      install={<InstallArea />}
    />
  )
}
