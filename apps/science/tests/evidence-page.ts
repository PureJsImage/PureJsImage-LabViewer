import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { build } from 'vite'

const app = resolve(import.meta.dirname, '..')
const types: Readonly<Record<string, string>> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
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

interface ServedPage {
  readonly url: string
  close(): Promise<void>
}

/** A page with nothing but the client of the evidence Worker and a file input. */
export const serveEvidencePage = (): Promise<ServedPage> => servePage('evidence-page-entry.ts')

/** The paper view in an empty frame, with a file input. */
export const servePaperPage = (): Promise<ServedPage> => servePage('paper-page-entry.tsx')

/** It is built like the app and served with the headers of the app. */
async function servePage(entry: string): Promise<ServedPage> {
  const output = await build({
    root: app,
    configFile: false,
    logLevel: 'error',
    plugins: [react()],
    worker: { format: 'es' },
    build: {
      write: false,
      copyPublicDir: false,
      rollupOptions: {
        input: join(app, 'tests', entry),
        output: { entryFileNames: 'page.js' },
      },
    },
  })
  const files = new Map<string, string | Uint8Array>()
  for (const bundle of Array.isArray(output) ? output : [output]) {
    if (!('output' in bundle)) throw new Error('Expected a production build')
    for (const item of bundle.output)
      files.set(`/${item.fileName}`, item.type === 'chunk' ? item.code : item.source)
  }
  const styles = [...files.keys()].filter((path) => path.endsWith('.css'))
  files.set(
    '/',
    `<!doctype html><html lang="en"><title>Evidence</title><link rel="icon" href="data:,">${styles
      .map((path) => `<link rel="stylesheet" href="${path}">`)
      .join(
        '',
      )}<div id="root"></div><input aria-label="Choose local scientific files" type="file" multiple><script type="module" src="/page.js"></script></html>`,
  )
  const headers = await publishedHeaders()
  const server = createServer((request, response) => {
    const { pathname: path } = new URL(request.url ?? '/', 'http://127.0.0.1')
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
