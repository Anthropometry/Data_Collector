/** F9 step bar per participant: Consent → About → Measurements → Photos → Show → Done. */
export type StepName = 'consent' | 'about' | 'measurements' | 'photos' | 'show' | 'done'

export const STEPS: readonly { name: StepName; label: string }[] = [
  { name: 'consent', label: 'Consent' },
  { name: 'about', label: 'About' },
  { name: 'measurements', label: 'Measurements' },
  { name: 'photos', label: 'Photos' },
  { name: 'show', label: 'Show' },
  { name: 'done', label: 'Done' },
]

export function StepBar({ at }: { at: StepName }) {
  const here = STEPS.findIndex((s) => s.name === at)
  return (
    <nav aria-label="Steps for this participant">
      <ol className="flex flex-wrap gap-1">
        {STEPS.map((s, i) => (
          <li
            key={s.name}
            aria-current={i === here ? 'step' : undefined}
            className={`rounded-full px-2 py-1 text-sm ${
              i === here ? 'bg-accent font-bold text-brand-dark' : i < here ? 'bg-white text-brand-dark' : 'border border-muted text-slate-600'
            }`}
          >
            {i < here ? '✓ ' : ''}
            {s.label}
          </li>
        ))}
      </ol>
    </nav>
  )
}
