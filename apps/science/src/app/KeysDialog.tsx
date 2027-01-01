import { Button } from '@pji-workbench/ui'
import { useEffect, useRef } from 'react'
import { handleDialogKeyDown } from './dialog-keyboard.js'
import { KEY_HELP } from './keys.js'

/** The help with all keys. */
export function KeysDialog({ onClose }: { readonly onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const before = document.activeElement
    close.current?.focus()
    return () => {
      if (before instanceof HTMLElement) before.focus()
    }
  }, [])
  return (
    <div className="url-dialog-backdrop">
      <section
        aria-labelledby="keys-title"
        aria-modal="true"
        className="url-dialog keys-dialog"
        onKeyDown={(event) => handleDialogKeyDown(event, onClose)}
        role="dialog"
      >
        <h2 id="keys-title">Keys</h2>
        <div className="keys-dialog__groups">
          {KEY_HELP.map(({ keys, title }) => (
            <div key={title}>
              <h3>{title}</h3>
              <dl>
                {keys.map(([key, does]) => (
                  <div key={key}>
                    <dt>
                      <kbd>{key}</kbd>
                    </dt>
                    <dd>{does}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
        <p>A single letter works while the image or its tools have the focus, never in a field.</p>
        <div className="url-dialog__actions">
          <Button onClick={onClose} ref={close}>
            Close
          </Button>
        </div>
      </section>
    </div>
  )
}
