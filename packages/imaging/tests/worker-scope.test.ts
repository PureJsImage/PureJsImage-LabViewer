import { rpcRequest } from '@pji-workbench/contracts'
import { expect, it, vi } from 'vitest'
import { installImagingWorker } from '../src/worker-scope.js'

it('keeps the same responding host if a lazy import runs the entry a second time', async () => {
  const scope: {
    onmessage: ((event: MessageEvent<unknown>) => void) | null
    postMessage: ReturnType<typeof vi.fn>
  } = {
    onmessage: null,
    postMessage: vi.fn(),
  }
  vi.stubGlobal('self', scope)
  try {
    installImagingWorker()
    const handler = scope.onmessage
    expect(handler).toBeTypeOf('function')
    installImagingWorker()
    expect(scope.onmessage).toBe(handler)
    scope.onmessage?.(
      new MessageEvent('message', { data: rpcRequest('test', 'worker.initialize', null) }),
    )
    await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalledTimes(1))
    expect(scope.postMessage.mock.calls[0]?.[0]).toMatchObject({
      requestId: 'test',
      kind: 'worker.initialize',
      ok: true,
    })
  } finally {
    vi.unstubAllGlobals()
  }
})
