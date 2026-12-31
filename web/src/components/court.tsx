import type { Coverage } from '@/lib/types';

const SURFACE: Record<Coverage, string> = {
  GRASS: '#3f7d3c',
  ARTIFICIAL: '#1f7a52',
  PARQUET: '#c08348',
  CONCRETE: '#2b62a6',
  SAND: '#d3a55a',
  OTHER: '#5d6e74',
};

/**
 * A plan of the court seen from above, drawn from its sport and surface.
 * It stands in when a venue has no photo, and tells fields apart at a glance.
 */
export function Court({
  sport,
  coverage,
  className = '',
}: {
  sport: string;
  coverage: Coverage | null;
  className?: string;
}) {
  const surface = SURFACE[coverage ?? 'OTHER'];
  const turf = coverage === 'GRASS' || coverage === 'ARTIFICIAL';
  return (
    <svg
      viewBox="0 0 320 200"
      preserveAspectRatio="xMidYMid slice"
      className={className}
      aria-hidden="true"
      style={{ background: surface }}
    >
      {turf &&
        [0, 2, 4, 6].map((i) => <rect key={i} x={i * 40} width="40" height="200" fill="#fff" opacity="0.07" />)}
      <g fill="none" stroke="#fff" strokeWidth="2.5" opacity="0.92">
        {LINES[sport] ?? LINES.football}
      </g>
    </svg>
  );
}

const LINES: Record<string, React.ReactNode> = {
  football: (
    <>
      <rect x="30" y="24" width="260" height="152" />
      <path d="M160 24v152M30 60h42v80H30M290 60h-42v80h42M30 82h16v36H30M290 82h-16v36h16" />
      <circle cx="160" cy="100" r="25" />
      <path d="M72 86a20 20 0 0 1 0 28M248 86a20 20 0 0 0 0 28" />
    </>
  ),
  basketball: (
    <>
      <rect x="30" y="24" width="260" height="152" />
      <path d="M160 24v152M30 76h56v48H30M290 76h-56v48h56" />
      <circle cx="160" cy="100" r="18" />
      <circle cx="86" cy="100" r="18" />
      <circle cx="234" cy="100" r="18" />
      <path d="M30 36h16a66 66 0 0 1 0 128H30M290 36h-16a66 66 0 0 0 0 128h16" />
    </>
  ),
  tennis: (
    <>
      <rect x="38" y="36" width="244" height="128" />
      <path d="M38 52h244M38 148h244M96 52v96M224 52v96M96 100h128" />
      <path d="M160 26v148" strokeWidth="4" />
    </>
  ),
  volleyball: (
    <>
      <rect x="48" y="44" width="224" height="112" />
      <path d="M123 44v112M197 44v112" />
      <path d="M160 34v132" strokeWidth="4" />
    </>
  ),
  badminton: (
    <>
      <rect x="50" y="50" width="220" height="100" />
      <path d="M50 58h220M50 142h220M62 50v100M258 50v100M128 50v100M192 50v100M50 100h78M192 100h78" />
      <path d="M160 40v120" strokeWidth="4" />
    </>
  ),
  'table-tennis': (
    <>
      <rect x="70" y="52" width="180" height="96" />
      <path d="M70 100h180" strokeWidth="1.5" />
      <path d="M160 42v116" strokeWidth="4" />
    </>
  ),
};
