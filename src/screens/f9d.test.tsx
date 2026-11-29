// @vitest-environment jsdom
/** F9d Show the participant screen: at most twice, measurements in the collector's unit, three photos and outlines, Close and save; step bar; list buttons. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ShowFlow, showInUnit, type ShowContentData } from './Show'
import { PracticeList } from './Practice'
import { StepBar } from '../components/StepBar'
import type { PracticeRow } from '../lib/practice'
import type { QueuedView } from '../lib/viewQueue'
import type { OpenResult } from '../lib/showQueue'

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:fake')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const v = (view: 'front' | 'side' | 'back') => ({ view, photo: new Uint8Array([0xff]), mask: new Uint8Array([0x89]) }) as unknown as QueuedView

const content = (): ShowContentData => ({
  card: {
    about: { sex: 'female', ageRange: '25-34', clothing: 'light' },
    intimateOk: false,
    weight: { kg: 64.5, source: 'scale', confirmedUnusual: false },
    entries: {
      height: { code: 'height', unit: 'cm', readingsTyped: ['165.0', '165.2'], skipped: false, skipReason: null, skipNote: null, confirmedUnusual: false, heightMethod: 'steel_tape', hairAddsHeight: false, measuredAt: 'x' },
      waist_girth: { code: 'waist_girth', unit: 'cm', readingsTyped: [], skipped: true, skipReason: 'declined', skipNote: null, confirmedUnusual: false, heightMethod: null, hairAddsHeight: null, measuredAt: 'x' },
    },
  },
  views: { front: v('front'), side: v('side'), back: v('back') },
})

function flow(over: Partial<Parameters<typeof ShowFlow>[0]> = {}) {
  let left = 2
  const props = {
    unit: 'cm' as const,
    left: 2,
    viewsReady: true,
    open: vi.fn(async (): Promise<OpenResult> => (left-- > 0 ? 'open' : 'limit')),
    load: vi.fn(async () => content()),
    close: vi.fn(async () => 'closed' as const),
    onDone: vi.fn(),
    onLater: vi.fn(),
    onPhotos: vi.fn(),
    ...over,
  }
  render(<ShowFlow {...props} />)
  return props
}

describe('F9d Show the participant', () => {
  it('ALLOW: open, see measurements, photos and outlines; open once more; then no more', async () => {
    const p = flow()
    screen.getByText('Can be opened 2 times.')
    fireEvent.click(screen.getByRole('button', { name: 'Show the participant' }))
    await screen.findByRole('heading', { name: 'Your record' })
    const m = screen.getByRole('region', { name: 'Measurements' })
    within(m).getByText('Height')
    within(m).getByText('165.1 cm')
    within(m).getByText('not taken')
    within(m).getByText('64.5 kg')
    for (const name of ['Front', 'Side', 'Back']) {
      screen.getByRole('img', { name: `${name} photo, face covered` })
      screen.getByRole('img', { name: `${name} outline` })
    }
    fireEvent.click(screen.getByRole('button', { name: 'Done showing' }))
    expect(URL.revokeObjectURL).toHaveBeenCalled()
    screen.getByText('Can be opened 1 more time.')
    fireEvent.click(screen.getByRole('button', { name: 'Show the participant' }))
    await screen.findByRole('heading', { name: 'Your record' })
    fireEvent.click(screen.getByRole('button', { name: 'Done showing' }))
    screen.getByText('Already shown twice.')
    expect((screen.getByRole('button', { name: 'Show the participant' }) as HTMLButtonElement).disabled).toBe(true)
    expect(p.open).toHaveBeenCalledTimes(2)
  })

  it('DENY: a third opening refused by the phone shows a plain message', async () => {
    flow({ open: vi.fn(async () => 'limit' as const) })
    fireEvent.click(screen.getByRole('button', { name: 'Show the participant' }))
    await screen.findByText('Already shown twice. Close and save now.')
    expect(screen.queryByRole('heading', { name: 'Your record' })).toBeNull()
  })

  it('measurements in inches for a collector using inches', () => {
    expect(showInUnit(873, 'in')).toBe('34 ⅜ in')
    expect(showInUnit(254, 'in')).toBe('10 in')
    expect(showInUnit(873, 'cm')).toBe('87.3 cm')
  })

  it('Close and save asks once more, then locks: nothing to show any more', async () => {
    const p = flow()
    fireEvent.click(screen.getByRole('button', { name: 'Close and save' }))
    screen.getByText(/can't be seen again on this phone/)
    expect(p.close).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Tap again: Close and save' }))
    await screen.findByRole('heading', { name: 'Closed and saved' })
    expect(p.close).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Show the participant' })).toBeNull()
    within(screen.getByRole('navigation', { name: 'Steps for this participant' })).getByText('Done')
    fireEvent.click(screen.getByRole('button', { name: 'Back to list' }))
    expect(p.onDone).toHaveBeenCalled()
  })

  it('DENY: without front, side and back: no showing, no closing; Photos offered', () => {
    const p = flow({ viewsReady: false })
    screen.getByText('Front, side and back are needed first.')
    expect((screen.getByRole('button', { name: 'Show the participant' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Close and save' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Photos' }))
    expect(p.onPhotos).toHaveBeenCalled()
  })

  it('DENY: the phone refusing the close (views missing) keeps the record open', async () => {
    flow({ close: vi.fn(async () => 'views_needed' as const) })
    fireEvent.click(screen.getByRole('button', { name: 'Close and save' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tap again: Close and save' }))
    await screen.findByText('Front, side and back are needed before Close and save.')
    expect(screen.queryByRole('heading', { name: 'Closed and saved' })).toBeNull()
  })
})

describe('F9 step bar', () => {
  it('Consent → About → Measurements → Photos → Show → Done, with the current step marked', () => {
    render(<StepBar at="photos" />)
    const items = screen.getAllByRole('listitem')
    expect(items.map((i) => i.textContent?.replace('✓ ', ''))).toEqual(['Consent', 'About', 'Measurements', 'Photos', 'Show', 'Done'])
    expect(items[3].getAttribute('aria-current')).toBe('step')
    expect(items[2].textContent).toMatch(/^✓/)
    expect(items[4].textContent).not.toMatch(/✓/)
  })
})

describe('F9d practice list', () => {
  const row = (over: Partial<PracticeRow>): PracticeRow => ({ id: 'a', practiceNo: 1, ageGroup: 'adult', status: 'draft', createdAt: '2026-11-29T09:00:00Z', waiting: false, hasConsent: true, measured: true, ...over })

  it('Show once the three views are in; DENY: nothing to open on a closed participant', async () => {
    const onShow = vi.fn()
    render(
      <PracticeList
        load={async () => [row({ id: 'a', practiceNo: 1, photosDone: true }), row({ id: 'b', practiceNo: 2, photosDone: true, closed: true })]}
        remove={vi.fn()}
        onNew={vi.fn()}
        onBack={vi.fn()}
        onMeasure={vi.fn()}
        onPhotos={vi.fn()}
        onShow={onShow}
      />,
    )
    const a = await waitFor(() => screen.getByRole('listitem', { name: 'Practice P-0001' }))
    fireEvent.click(within(a).getByRole('button', { name: 'Show' }))
    expect(onShow).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }))
    const b = screen.getByRole('listitem', { name: 'Practice P-0002' })
    within(b).getByText(/closed and saved/)
    for (const name of ['Show', 'View', 'Measure', 'Photos']) expect(within(b).queryByRole('button', { name })).toBeNull()
  })
})
