import { msg } from '../i18n/msg'
// Browser side of a room: one WebSocket, automatic reconnect, seat token in localStorage.

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ClientMsg, ServerMsg } from './protocol'

type RoomView = Extract<ServerMsg, { type: 'state' }>

/** Where the room server lives. Dev: same machine on :8787 (works from a phone on the LAN too). Prod: set VITE_RUMMY_SERVER. */
export function serverUrl(): string | null {
  const env = import.meta.env.VITE_RUMMY_SERVER as string | undefined
  if (env) return env.replace(/\/$/, '')
  return import.meta.env.DEV ? `ws://${location.hostname}:8787` : null
}

export const newCode = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // no 0/O/1/I
  return Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => alphabet[b % alphabet.length]).join('')
}

export function useRoom(code: string, name: string) {
  const [view, setView] = useState<RoomView | null>(null)
  const [conn, setConn] = useState<'connecting' | 'open' | 'closed'>('connecting')
  const [error, setError] = useState('')
  const [errorCount, setErrorCount] = useState(0)
  const [fatal, setFatal] = useState('')
  const ws = useRef<WebSocket | null>(null)
  const nameRef = useRef(name)
  nameRef.current = name

  useEffect(() => {
    const base = serverUrl()
    if (!base) { setFatal(msg('on.noServer')); return }
    let closed = false
    let retry = 0
    let timer: ReturnType<typeof setTimeout>
    const tokenKey = `rummy45:token:${code}`
    const open = () => {
      setConn('connecting')
      const s = new WebSocket(`${base}/room/${code}`)
      ws.current = s
      s.onopen = () => {
        retry = 0
        s.send(JSON.stringify({ type: 'join', name: nameRef.current, token: localStorage.getItem(tokenKey) ?? undefined } satisfies ClientMsg))
      }
      s.onmessage = (e) => {
        const m = JSON.parse(e.data) as ServerMsg
        if (m.type === 'welcome') { localStorage.setItem(tokenKey, m.token); setConn('open'); setFatal('') }
        else if (m.type === 'state') { setView(m); setError('') }
        else if (m.type === 'error' && m.message === msg('on.removed')) {
          closed = true; localStorage.removeItem(tokenKey); setFatal(m.message); s.close()
        } else if (m.type === 'error') {
          // Before we have a seat, an error means we can't join this room.
          if (!localStorage.getItem(tokenKey)) setFatal(m.message)
          setError(m.message); setErrorCount((n) => n + 1)
        }
      }
      s.onclose = () => {
        if (closed) return
        setConn('closed')
        timer = setTimeout(open, Math.min(1000 * 2 ** retry++, 8000))
      }
    }
    open()
    // A phone that slept comes back with a dead socket: reconnect right away.
    const wake = () => { if (!closed && document.visibilityState === 'visible' && ws.current && ws.current.readyState > 1) { clearTimeout(timer); open() } }
    document.addEventListener('visibilitychange', wake)
    return () => { closed = true; clearTimeout(timer); document.removeEventListener('visibilitychange', wake); ws.current?.close() }
  }, [code])

  const send = useCallback((m: ClientMsg) => { if (ws.current?.readyState === 1) ws.current.send(JSON.stringify(m)) }, [])
  return { view, conn, error, errorCount, fatal, send, clearError: () => setError('') }
}
