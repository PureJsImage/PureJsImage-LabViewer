import { ThemeRoot } from '@pji-workbench/ui'

import type { PublicEnvironment } from './environment.js'
import { LIBRARY_SITE_URL, SHOWCASE_CARDS } from './showcase.js'

export function App({ environment }: { readonly environment: PublicEnvironment }) {
  return (
    <ThemeRoot className="gallery-theme" theme="dark">
      <div
        className="gallery"
        data-environment={environment.appEnvironment}
        data-gallery-ready="true"
      >
        <header className="gallery-header">
          <p className="gallery-kicker">
            <img src="/purejsimage.png" alt="" width="44" height="44" /> PureJsImage
          </p>
          <h1>Explore images in your browser</h1>
          <p>
            Open a microscopy image or explore a map. You can start with an example or use your own
            files.
          </p>
        </header>
        <ul className="gallery-grid">
          {SHOWCASE_CARDS.map((card) => (
            <li key={card.id}>
              {card.status === 'planned' || card.href === undefined ? (
                <article aria-disabled="true" className="gallery-card gallery-card--planned">
                  <p className="gallery-kicker">Planned</p>
                  <h2>{card.title}</h2>
                  <p>{card.summary}</p>
                  <span>{card.hostLabel}</span>
                </article>
              ) : (
                <a className="gallery-card" href={card.href}>
                  <p className="gallery-kicker">Live</p>
                  <h2>{card.title}</h2>
                  <p>{card.summary}</p>
                  <span>{card.hostLabel}</span>
                </a>
              )}
            </li>
          ))}
        </ul>
        <footer className="gallery-footer">
          <p>
            Building an imaging tool? Read the{' '}
            <a href={LIBRARY_SITE_URL}>PureJsImage documentation</a>.
          </p>
        </footer>
      </div>
    </ThemeRoot>
  )
}
