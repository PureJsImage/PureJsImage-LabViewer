import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { build } from 'vite'

const app = resolve(import.meta.dirname, '..')
const types: Readonly<Record<string, string>> = {
  '.js': 'text/javascript',
  '.html': 'text/html; charset=utf-8',
}

/** The headers of the published app, from the file that the host reads. */
async function publishedHeaders(): Promise<Record<string, string>> {
  const lines = (await readFile(join(app, 'public/_headers'), 'utf8')).split('\n')
  const headers: Record<string, string> = {}
  for (const line of lines.slice(lines.indexOf('/*') + 1)) {
    const [, name, value] = /^ {2}([\w-]+): (.+)$/u.exec(line) ?? []
    if (!name || !value) break
    headers[name] = value
  }
  if (!headers['Content-Security-Policy']) throw new Error('The app has no security policy')
  return headers
}

/**
 * A page with nothing but the client of the evidence Worker and a file input. It is built like the
 * app and served with the headers of the app.
 */
export async function serveEvidencePage(): Promise<{ url: string; close: () => Promise<void> }> {
  const output = await build({
    root: app,
    configFile: false,
    logLevel: 'error',
    worker: { format: 'es' },
    build: {
      write: false,
      copyPublicDir: false,
      rollupOptions: {
        input: join(app, 'tests/evidence-page-entry.ts'),
        output: { entryFileNames: 'page.js' },
      },
    },
  })
  const files = new Map<string, string | Uint8Array>([
    [
      '/',
      '<!doctype html><title>Evidence</title><link rel="icon" href="data:,"><input type="file" multiple><script type="module" src="/page.js"></script>',
    ],
  ])
  for (const bundle of Array.isArray(output) ? output : [output]) {
    if (!('output' in bundle)) throw new Error('Expected a production build')
    for (const item of bundle.output)
      files.set(`/${item.fileName}`, item.type === 'chunk' ? item.code : item.source)
  }
  const headers = await publishedHeaders()
  const server = createServer((request, response) => {
    const path = request.url ?? ''
    const body = files.get(path)
    response.writeHead(body === undefined ? 404 : 200, {
      ...headers,
      'Content-Type': types[extname(path) || '.html'] ?? 'application/octet-stream',
    })
    response.end(body)
  })
  await new Promise<void>((listening, failed) => {
    server.on('error', failed).listen(0, '127.0.0.1', listening)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('The test server has no port')
  return {
    url: `http://127.0.0.1:${address.port}/`,
    close: () =>
      new Promise((closed) => {
        server.close(() => closed())
        server.closeAllConnections()
      }),
  }
}
