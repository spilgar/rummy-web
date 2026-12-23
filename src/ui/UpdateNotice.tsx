import { useEffect, useState } from 'react'
import { t, useLang } from '../i18n'

// Checks for a newer release whenever the app comes back to the foreground (an iPhone Home Screen app
// stays paused in the background, so it never reloads by itself). It only shows a button: the page is
// never reloaded in the middle of a hand.
export function UpdateNotice() {
  const [stale, setStale] = useState(false)
  useLang()
  useEffect(() => {
    if (!import.meta.env.PROD) return
    let last = 0
    const check = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 15000) return
      last = Date.now()
      try {
        // no-store skips the 10 minute HTTP cache GitHub Pages puts on every file
        const res = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' })
        if (!res.ok) return
        const { id } = await res.json() as { id?: string }
        if (id && id !== __BUILD_ID__) setStale(true)
      } catch { /* offline: try again next time */ }
    }
    check()
    document.addEventListener('visibilitychange', check)
    addEventListener('focus', check)
    addEventListener('online', check)
    const timer = setInterval(check, 5 * 60 * 1000)
    return () => { document.removeEventListener('visibilitychange', check); removeEventListener('focus', check); removeEventListener('online', check); clearInterval(timer) }
  }, [])
  if (!stale) return null
  return <button className="update-btn" onClick={() => location.reload()}>↻ {t('update.new')}</button>
}
