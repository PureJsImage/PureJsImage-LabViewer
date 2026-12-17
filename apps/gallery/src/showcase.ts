/** Intended public hosts. This repository deploys Cloudflare UI apps, not the library homepage. */
export const LIBRARY_SITE_URL = 'https://purejsimage.com'
export const SCIENCE_APP_URL = 'https://lab.purejsimage.com'
export const GEO_APP_URL = 'https://geo.purejsimage.com'

export const SHOWCASE_CARDS = Object.freeze([
  Object.freeze({
    id: 'science',
    title: 'PureJsImage Lab',
    summary:
      'Inspect microscopy images, measure regions, count particles and replay your analysis.',
    href: SCIENCE_APP_URL,
    status: 'live' as const,
    hostLabel: 'lab.purejsimage.com',
  }),
  Object.freeze({
    id: 'geo',
    title: 'PureJsImage Atlas',
    summary: 'Open a GeoTIFF, combine spectral bands and trace elevation across terrain.',
    href: GEO_APP_URL,
    status: 'live' as const,
    hostLabel: 'geo.purejsimage.com',
  }),
  Object.freeze({
    id: 'medical',
    title: 'Medical',
    summary: 'A future workspace for medical research images.',
    href: undefined,
    status: 'planned' as const,
    hostLabel: 'Not scheduled',
  }),
])
