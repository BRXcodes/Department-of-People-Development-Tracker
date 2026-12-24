import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'

// Stamps dist/sw.js with a build id and the list of files to keep for offline use.
function swStamp() {
  let files = []
  return {
    name: 'sw-stamp',
    apply: 'build',
    generateBundle(_, bundle) {
      files = Object.values(bundle)
        .filter(f => (f.type === 'chunk' && f.isEntry) || f.fileName.endsWith('.css'))
        .map(f => '/' + f.fileName)
    },
    closeBundle() {
      const p = 'dist/sw.js'
      if (!existsSync(p)) throw new Error('sw-stamp: dist/sw.js is missing, so the service worker would ship unstamped. Check public/sw.js.')
      const id = createHash('sha1').update(files.join('|') + Date.now()).digest('hex').slice(0, 10)
      const list = ['/', '/manifest.webmanifest', '/favicon.svg', '/fonts/Inter-var.woff2', '/fonts/SpaceGrotesk-var.woff2', '/icons/icon-192.png', ...files]
      const src = readFileSync(p, 'utf8')
      if (!src.includes('__BUILD_ID__') || !src.includes('__PRECACHE_LIST__')) throw new Error('sw-stamp: placeholders not found in dist/sw.js')
      writeFileSync(p, src.replace('__BUILD_ID__', id).replace('__PRECACHE_LIST__', JSON.stringify(list)))
    },
  }
}

export default defineConfig({
  plugins: [react(), swStamp()],
  build: {
    rollupOptions: {
      output: {
        // Libraries change rarely: keep them in their own files so phones re-download only app code on a deploy.
        manualChunks: {
          vendor: ['react', 'react-dom'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
})
