import type { Page } from '@playwright/test'

/** Lets the page keep back the answer to the next request of one kind. */
export async function keepAnswersBack(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const held: (() => void)[] = []
    let waiting: string | undefined
    let heldRequest: unknown
    Object.assign(window, {
      holdNext: (kind: string) => {
        waiting = kind
      },
      release: (count: number) => {
        for (const deliver of held.splice(0, count)) deliver()
      },
      held: () => held.length,
    })
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
      if (
        waiting !== undefined &&
        typeof message === 'object' &&
        message !== null &&
        'kind' in message
      ) {
        if (message.kind === waiting && 'requestId' in message) {
          waiting = undefined
          heldRequest = message.requestId
        }
      }
      Reflect.apply(post, this, [message, ...rest])
    }
    const listen = Worker.prototype.addEventListener
    Worker.prototype.addEventListener = function (
      this: Worker,
      type: string,
      listener: (event: Event) => void,
      ...rest: unknown[]
    ) {
      const late = (event: Event): void => {
        const data: unknown = event instanceof MessageEvent ? event.data : undefined
        const isHeld =
          typeof data === 'object' &&
          data !== null &&
          'requestId' in data &&
          heldRequest !== undefined &&
          data.requestId === heldRequest
        if (isHeld) held.push(() => listener(event))
        else listener(event)
      }
      Reflect.apply(listen, this, [type, type === 'message' ? late : listener, ...rest])
    }
  })
}
export const holdNext = (page: Page, kind: string) => page.evaluate(`window.holdNext('${kind}')`)
export const held = (page: Page) => page.evaluate('window.held()')
/** Delivers all answers that are kept back, or only the oldest ones. */
export async function release(page: Page, count = 1_000): Promise<void> {
  await page.evaluate(`window.release(${count})`)
  // Long enough for a wrong answer to arrive.
  await page.waitForTimeout(300)
}
