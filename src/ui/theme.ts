import { useSyncExternalStore } from 'react'

export const THEMES = ['slate', 'dusk'] as const
export type Theme = (typeof THEMES)[number]
const KEY = 'rummy45:theme'
const COLORS: Record<Theme, string> = { slate: '#12151f', dusk: '#16262b' }
const listeners = new Set<() => void>()

function read(): Theme {
  const q = new URLSearchParams(location.search).get('theme') // ?theme=dusk overrides for a visit
  if (q && (THEMES as readonly string[]).includes(q)) return q as Theme
  try { const v = localStorage.getItem(KEY); if (v && (THEMES as readonly string[]).includes(v)) return v as Theme } catch { /* ignore */ }
  return 'slate'
}
let current: Theme = read()

function apply() {
  document.documentElement.dataset.theme = current
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COLORS[current])
}
apply()

export function setTheme(t: Theme) {
  current = t
  try { localStorage.setItem(KEY, t) } catch { /* ignore */ }
  apply(); listeners.forEach((l) => l())
}
export function useTheme(): Theme {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb) } }, () => current)
}
