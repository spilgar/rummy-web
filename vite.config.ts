import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

// A new id on every build; the page compares its own id with the one in /version.json to spot a release.
function versionFile(): Plugin {
  let id = ''
  return {
    name: 'version-file',
    config() { id = String(Date.now()); return { define: { __BUILD_ID__: JSON.stringify(id) } } },
    closeBundle() { writeFileSync(join('dist', 'version.json'), JSON.stringify({ id })) },
  }
}

export default defineConfig({
  // GitHub Pages serves from /<repo>/; the deploy workflow sets BASE.
  base: process.env.BASE ?? '/',
  plugins: [react(), versionFile()],
})
