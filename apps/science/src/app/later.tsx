import { Button } from '@pji-workbench/ui'
import { type ComponentType, useEffect, useState } from 'react'

const loads = new Set<() => Promise<unknown>>()
let isIdle = false

/**
 * A part of the page that is not in the first load. It comes with its first use, or earlier with
 * `loadLaterParts`. A part that is already there shows at once. `lazy` of React would show an empty
 * place first and keep it for up to 300 ms. It would also end the whole page when the part does not
 * come, and with it the work on an open image.
 */
export function later<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
): ComponentType<Props> {
  let Part: ComponentType<Props> | undefined
  const fetchPart = async (): Promise<void> => {
    Part ??= await load()
  }
  loads.add(fetchPart)
  // A part inside another part is known only when the outer one is there.
  if (isIdle) void fetchPart().catch(() => undefined)
  return function Later(props: Props) {
    const [state, setState] = useState<'loading' | 'ready' | 'failed'>(
      Part === undefined ? 'loading' : 'ready',
    )
    useEffect(() => {
      if (state !== 'loading') return
      fetchPart().then(
        () => setState('ready'),
        () => setState('failed'),
      )
    }, [state])
    if (Part !== undefined) return <Part {...props} />
    if (state !== 'failed') return null
    return (
      <div role="alert">
        <p>This part of the Lab did not load. Your work is still open.</p>
        <Button onClick={() => setState('loading')}>Try again</Button>
      </div>
    )
  }
}

/** Fetches all these parts while nobody waits for them. A part that fails is tried again on use. */
export function loadLaterParts(): void {
  isIdle = true
  for (const load of loads) void load().catch(() => undefined)
}
