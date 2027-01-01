import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/**
 * All modules that are always loaded at the start lie in one file. Without this, each small piece
 * that a later part needs too becomes a file and a request of its own.
 */
const startInOneFile = {
  codeSplitting: {
    groups: [
      {
        name: 'start',
        tags: ['$initial' as const],
        // WebKit can run the file of a Worker again when a later part imports from it. Two copies
        // of the shared code would not know each other, so it stays out of that file.
        test: (id: string) => !id.endsWith('/imaging-worker-entry.ts'),
      },
    ],
  },
}

export default defineConfig({
  plugins: [react(), cloudflare()],
  build: {
    sourcemap: true,
    // The import of a part follows at once, so a link for the same file wins nothing. When such a
    // link fails, WebKit keeps the failure and never asks for the file again.
    modulePreload: {
      resolveDependencies: (file, needed) => needed.filter((name) => name !== file),
    },
    rolldownOptions: { output: startInOneFile },
  },
  worker: {
    format: 'es',
    rolldownOptions: { output: startInOneFile },
  },
})
