import type { RegionGeometry } from '../../region-editing.js'

const PATHS = {
  check: 'M14.5 8a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0ZM5.3 8.2l1.9 1.9 3.6-3.9',
  eye: 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8ZM10 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  hidden:
    'M6.2 3.8A6.4 6.4 0 0 1 8 3.5C12 3.5 14.5 8 14.5 8a12 12 0 0 1-1.8 2.3M4.2 4.9A11 11 0 0 0 1.5 8S4 12.5 8 12.5a6.3 6.3 0 0 0 3.2-.9M2 2l12 12',
  trash: 'M2.5 4.5h11M6 4.5v-2h4v2M4 4.5l.6 9h6.8l.6-9M6.7 7v4M9.3 7v4',
  warning: 'M8 2.2 14.6 13.5H1.4ZM8 6.5v3.2M8 11.6v.1',
} as const

/** A small drawing beside words. The words say the same, so it has no name. */
export function Mark({ name }: { readonly name: keyof typeof PATHS }) {
  return (
    <svg
      aria-hidden="true"
      className="measure-mark"
      fill="none"
      height="16"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.3"
      viewBox="0 0 16 16"
      width="16"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}

const SHAPES: Readonly<Record<RegionGeometry['kind'], string>> = {
  point: 'M5 1v8M1 5h8',
  'line-segment': 'M1 5h8',
  polyline: 'M1 8l3-5 2 4 3-5',
  rectangle: 'M1.5 1.5h7v7h-7z',
  ellipse: 'M9 5A4 3.2 0 1 1 1 5a4 3.2 0 0 1 8 0Z',
  polygon: 'M5 1l4 3-1.5 5h-5L1 4z',
}

/** The shape of a region in front of its name. */
export function ShapeMark({ kind }: { readonly kind: RegionGeometry['kind'] }) {
  return (
    <svg
      aria-hidden="true"
      className="measure-shape"
      fill="none"
      height="10"
      stroke="currentColor"
      strokeWidth="1.3"
      viewBox="0 0 10 10"
      width="10"
    >
      <path d={SHAPES[kind]} />
    </svg>
  )
}
