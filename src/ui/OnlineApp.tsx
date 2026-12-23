import { useEffect, useState } from 'react'
import { useRoom } from '../online/useRoom'
import { App } from './App'
import { LangPicker } from './LangPicker'
import { ThemePicker } from './ThemePicker'
import { t, tr, useLang } from '../i18n'

const NAME_KEY = 'rummy45:name'

export function OnlineApp({ code, leave }: { code: string; leave: () => void }) {
  useLang()
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '')
  const [ready, setReady] = useState(() => !!localStorage.getItem(NAME_KEY))
  if (!ready) {
    return (
      <div className="setup">
        <h1>{t('on.title')}</h1>
        <LangPicker />
        <ThemePicker />
        <p>{t('on.room')} <b>{code}</b>. {t('on.askName')}</p>
        <label>{t('on.yourName')}<input value={name} maxLength={16} autoFocus onChange={(e) => setName(e.target.value)} /></label>
        <button className="primary" disabled={!name.trim()} onClick={() => { localStorage.setItem(NAME_KEY, name.trim()); setReady(true) }}>{t('on.join')}</button>
        <button onClick={leave}>{t('on.back')}</button>
      </div>
    )
  }
  return <Room code={code} name={name.trim()} leave={leave} />
}

function Room({ code, name, leave }: { code: string; name: string; leave: () => void }) {
  useLang()
  const { view, conn, error, errorCount, fatal, send } = useRoom(code, name)
  const [copied, setCopied] = useState(false)
  useEffect(() => { if (copied) { const t = setTimeout(() => setCopied(false), 1500); return () => clearTimeout(t) } }, [copied])

  if (fatal) return <div className="setup"><h1>{t('on.title')}</h1><p className="error">{tr(fatal)}</p><button onClick={leave}>{t('on.back')}</button></div>
  if (!view) return <div className="setup"><h1>{t('on.title')}</h1><p className="muted">{conn === 'closed' ? t('on.retrying') : t('on.connecting')}</p><button onClick={leave}>{t('on.back')}</button></div>

  const isHost = view.seat === view.host
  const banner = conn !== 'open' && <div className="conn-banner">{t('on.reconnecting')}</div>

  if (view.started && view.game) {
    return (
      <>
        {banner}
        <App online={{
          game: view.game, seat: view.seat, target: view.target, history: view.history, error, errorCount, isHost, connected: view.lobby.map((l) => l.connected), code,
          send: (move) => send({ type: 'move', move }),
          canUndo: !!view.canUndo,
          undo: () => send({ type: 'undo' }),
          nextRound: () => send({ type: 'nextRound' }),
          newGame: () => send({ type: 'newGame' }),
        }} />
      </>
    )
  }

  const link = `${location.origin}${location.pathname}#room=${code}`
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: 'Rummy 45', text: t('on.shareText'), url: link }); return } catch { /* cancelled */ } }
    await navigator.clipboard?.writeText(link); setCopied(true)
  }
  return (
    <div className="setup">
      {banner}
      <h1>{t('on.lobbyTitle')}</h1>
      <LangPicker />
      <ThemePicker />
      <p>{t('on.room')} <b>{code}</b>. {t('on.sendLink')}</p>
      <button className="primary" onClick={share}>{copied ? t('on.copied') : t('on.share')}</button>
      <ul className="lobby">
        {view.lobby.map((s, i) => (
          <li key={i}>
            <span className={'dot' + (s.connected ? ' on' : '')} /> {tr(s.name)}
            {i === view.host && <span className="badge">{t('on.host')}</span>}
            {i === view.seat && <span className="badge">{t('on.you')}</span>}
            {s.isBot && <span className="badge">{t('on.bot')}</span>}
            {isHost && i !== view.host && <button onClick={() => send({ type: 'removeSeat', seat: i })}>{t('on.remove')}</button>}
          </li>
        ))}
      </ul>
      {isHost ? (
        <>
          <button onClick={() => send({ type: 'addBot' })} disabled={view.lobby.length >= 4}>{t('on.addBot')}</button>
          <label>{t('botLevel')}
            <select value={view.level} onChange={(e) => send({ type: 'settings', target: view.target, level: e.target.value as 'easy' | 'normal' })}>
              <option value="easy">{t('level.easy')}</option><option value="normal">{t('level.normal')}</option>
            </select>
          </label>
          <label>{t('playTo')}
            <select value={view.target} onChange={(e) => send({ type: 'settings', target: +e.target.value, level: view.level })}>
              <option value={100}>{t('playTo.n', { n: 100 })}</option><option value={200}>{t('playTo.n', { n: 200 })}</option><option value={300}>{t('playTo.n', { n: 300 })}</option><option value={0}>{t('playTo.0')}</option>
            </select>
          </label>
          <button className="primary" disabled={view.lobby.length < 2} onClick={() => send({ type: 'start' })}>{t('on.start')}</button>
        </>
      ) : <p className="muted">{t('on.waitHost')}</p>}
      {error && <p className="error">{tr(error)}</p>}
      <button onClick={leave}>{t('on.leave')}</button>
    </div>
  )
}
