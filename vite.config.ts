import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Multi-page app: one page per flavour, sharing src/shared.
export default defineConfig({
  // GitHub Pages serves from /<repo>/; the deploy workflow sets BASE.
  base: process.env.BASE ?? '/',
  plugins: [react()],
  build: {
    rolldownOptions: {
      input: {
        home: resolve(import.meta.dirname, 'index.html'),
        vanilla: resolve(import.meta.dirname, 'vanilla/index.html'),
        r3f: resolve(import.meta.dirname, 'r3f/index.html'),
        rummy45: resolve(import.meta.dirname, 'rummy45/index.html'),
      },
    },
  },
})
