import { useSyncExternalStore } from 'react'
import en, { type Key } from './en'
import ro from './ro'
import { YOU, parseMsg, type Params } from './msg'

export type Lang = 'en' | 'ro'
export const LANGS: { code: Lang; label: string }[] = [{ code: 'ro', label: 'Română' }, { code: 'en', label: 'English' }]
const DICTS: Record<Lang, Record<string, string>> = { en, ro }
const LANG_KEY = 'rummy45:lang'

// Romanian is the default; the player's own choice is remembered on the device.
function load(): Lang {
  try { const v = localStorage.getItem(LANG_KEY); if (v === 'en' || v === 'ro') return v } catch { /* ignore */ }
  return 'ro'
}

let lang: Lang = load()
const listeners = new Set<() => void>()
const apply = () => { if (typeof document !== 'undefined') { document.documentElement.lang = lang; document.title = 'Rummy 45' } }
apply()

export const getLang = () => lang
export function setLang(l: Lang) {
  lang = l
  try { localStorage.setItem(LANG_KEY, l) } catch { /* ignore */ }
  apply()
  listeners.forEach((f) => f())
}
/** Subscribe a component to language changes; returns the current language. */
export function useLang(): Lang {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb) }, getLang)
}

/** Translate a key, filling `{x}` from params. Params that are encoded messages are translated too. */
export function t(key: Key | string, params?: Params): string {
  const d = DICTS[lang]
  const v = params?.p === YOU ? (d[key + '.you'] ?? d[key]) : d[key]
  const s = v ?? en[key as Key] ?? key
  return params ? s.replace(/\{(\w+)\}/g, (_, k) => (k in params ? tr(String(params[k])) : `{${k}}`)) : s
}

/** Turn a stored message ("~key~{json}") into text; ordinary strings pass through. */
export function tr(s: string): string {
  const m = parseMsg(s)
  return m ? t(m.key, m.params) : s
}
export { msg, YOU } from './msg'
