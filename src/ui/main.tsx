import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { OnlineApp } from './OnlineApp'
import { newCode, serverUrl } from '../online/useRoom'
import { UpdateNotice } from './UpdateNotice'
import { useLang } from '../i18n'
import './rummy45.css'

import './theme'

const roomFromHash = () => location.hash.match(/room=([A-Z0-9]{4,8})/i)?.[1].toUpperCase() ?? null

function Root() {
  useLang()
  const [code, setCode] = useState(roomFromHash)
  useEffect(() => {
    const on = () => setCode(roomFromHash())
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return (
    <>
      {code
        ? <OnlineApp code={code} leave={() => { history.replaceState(null, '', location.pathname + location.search); setCode(null) }} />
        : <App onPlayOnline={serverUrl() ? () => { location.hash = `room=${newCode()}` } : undefined} />}
      <UpdateNotice />
    </>
  )
}

createRoot(document.getElementById('root')!).render(<Root />)

// Installable and playable offline once it has been loaded over https (or localhost).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: `${import.meta.env.BASE_URL}` }).catch(() => {}))
}
