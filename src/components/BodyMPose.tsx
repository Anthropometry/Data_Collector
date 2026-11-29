/**
 * F9 BodyM pose drawings, made in the app (spec: "the app's own drawings"). Front and back: arms down
 * and held a little away from the body, feet apart. Side: arms down and close to the body, feet
 * together. Simple shapes in the palette's brown; the back view has no face marks.
 */
import type { ViewName } from '../lib/set2/framing'

const STROKE = '#6B4226'
const FILL = '#D9BF77'

export function BodyMPose({ view, size = 160 }: { view: ViewName; size?: number }) {
  const label = { front: 'Front: arms a little away from the body, feet apart', side: 'Side: arms close to the body, feet together', back: 'Back: like the front, back to the camera' }[view]
  return (
    <svg role="img" aria-label={label} viewBox="0 0 100 200" width={size / 2} height={size} className="mx-auto">
      {view === 'side' ? (
        <g stroke={STROKE} strokeWidth="2" fill={FILL} strokeLinejoin="round">
          <ellipse cx="50" cy="20" rx="10" ry="12" />
          <path d="M46 31 h8 v6 h-8 z" />
          <path d="M42 37 Q56 36 58 46 L57 98 Q50 104 43 98 L41 46 Q41 40 42 37 z" />
          <path d="M47 42 L49 96 L53 96 L52 42 z" fill="#C4B6A6" />
          <path d="M44 98 L45 182 L49 182 L50 104 L51 182 L55 182 L56 98 z" />
          <path d="M44 182 h12 v5 h-14 z" />
        </g>
      ) : (
        <g stroke={STROKE} strokeWidth="2" fill={FILL} strokeLinejoin="round">
          <circle cx="50" cy="20" r="11" />
          {view === 'front' && <path d="M45 20 h1 M54 20 h1" stroke={STROKE} strokeWidth="2" />}
          <path d="M46 31 h8 v6 h-8 z" />
          <path d="M34 38 Q50 34 66 38 L64 96 Q50 102 36 96 z" />
          <path d="M34 39 L24 94 L28 96 L37 48 z" />
          <path d="M66 39 L76 94 L72 96 L63 48 z" />
          <path d="M37 96 L33 182 L39 182 L49 104 L51 104 L61 182 L67 182 L63 96 z" />
          <path d="M31 182 h9 v5 h-11 z M60 182 h9 v5 h-9 z" />
        </g>
      )}
      <rect x="34" y="190" width="32" height="6" fill="#ffffff" stroke={STROKE} strokeWidth="1" />
    </svg>
  )
}
