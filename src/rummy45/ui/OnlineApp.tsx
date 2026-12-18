import { useEffect, useState } from 'react'
import { useRoom } from '../online/useRoom'
import { App } from './App'

const NAME_KEY = 'rummy45:name'

export function OnlineApp({ code, leave }: { code: string; leave: () => void }) {
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '')
  const [ready, setReady] = useState(() => !!localStorage.getItem(NAME_KEY))
  if (!ready) {
    return (
      <div className="setup">
        <h1>Rummy 45 online</h1>
        <p>Room <b>{code}</b>. What should the others call you?</p>
        <label>Your name<input value={name} maxLength={16} autoFocus onChange={(e) => setName(e.target.value)} /></label>
        <button className="primary" disabled={!name.trim()} onClick={() => { localStorage.setItem(NAME_KEY, name.trim()); setReady(true) }}>Join</button>
        <button onClick={leave}>Back</button>
      </div>
    )
  }
  return <Room code={code} name={name.trim()} leave={leave} />
}

function Room({ code, name, leave }: { code: string; name: string; leave: () => void }) {
  const { view, conn, error, fatal, send } = useRoom(code, name)
  const [copied, setCopied] = useState(false)
  useEffect(() => { if (copied) { const t = setTimeout(() => setCopied(false), 1500); return () => clearTimeout(t) } }, [copied])

  if (fatal) return <div className="setup"><h1>Rummy 45 online</h1><p className="error">{fatal}</p><button onClick={leave}>Back</button></div>
  if (!view) return <div className="setup"><h1>Rummy 45 online</h1><p className="muted">{conn === 'closed' ? 'Connection lost. Retrying…' : 'Connecting…'}</p><button onClick={leave}>Back</button></div>

  const isHost = view.seat === view.host
  const banner = conn !== 'open' && <div className="conn-banner">Connection lost. Reconnecting…</div>

  if (view.started && view.game) {
    return (
      <>
        {banner}
        <App online={{
          game: view.game, seat: view.seat, target: view.target, history: view.history, error, isHost, connected: view.lobby.map((l) => l.connected), code,
          send: (move) => send({ type: 'move', move }),
          nextRound: () => send({ type: 'nextRound' }),
          newGame: () => send({ type: 'newGame' }),
        }} />
      </>
    )
  }

  const link = `${location.origin}${location.pathname}#room=${code}`
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: 'Rummy 45', text: 'Join my Rummy 45 game', url: link }); return } catch { /* cancelled */ } }
    await navigator.clipboard?.writeText(link); setCopied(true)
  }
  return (
    <div className="setup">
      {banner}
      <h1>Rummy 45 lobby</h1>
      <p>Room <b>{code}</b>. Send friends the link:</p>
      <button className="primary" onClick={share}>{copied ? 'Link copied' : 'Share invite link'}</button>
      <ul className="lobby">
        {view.lobby.map((s, i) => (
          <li key={i}>
            <span className={'dot' + (s.connected ? ' on' : '')} /> {s.name}
            {i === view.host && <span className="badge">host</span>}
            {i === view.seat && <span className="badge">you</span>}
            {s.isBot && <span className="badge">bot</span>}
            {isHost && i !== view.host && <button onClick={() => send({ type: 'removeSeat', seat: i })}>Remove</button>}
          </li>
        ))}
      </ul>
      {isHost ? (
        <>
          <button onClick={() => send({ type: 'addBot' })} disabled={view.lobby.length >= 4}>Add a bot</button>
          <label>Bot level
            <select value={view.level} onChange={(e) => send({ type: 'settings', target: view.target, level: e.target.value as 'easy' | 'normal' })}>
              <option value="easy">Easy</option><option value="normal">Normal</option>
            </select>
          </label>
          <label>Play to
            <select value={view.target} onChange={(e) => send({ type: 'settings', target: +e.target.value, level: view.level })}>
              <option value={100}>100 points</option><option value={200}>200 points</option><option value={300}>300 points</option><option value={0}>One round</option>
            </select>
          </label>
          <button className="primary" disabled={view.lobby.length < 2} onClick={() => send({ type: 'start' })}>Start game</button>
        </>
      ) : <p className="muted">Waiting for the host to start…</p>}
      {error && <p className="error">{error}</p>}
      <button onClick={leave}>Leave</button>
    </div>
  )
}
