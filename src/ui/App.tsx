import { useEffect, useMemo, useRef, useState } from 'react'
import { DEFAULT_RULES, type GameState, type Move, type RuleConfig, applyMove, deal, newGame } from '../engine/game'
import { arrangeTiles, openingValue } from '../engine/melds'
import { type BotLevel, planTurn } from '../engine/bot'
import { isJoker } from '../engine/tiles'
import { TileView } from './TileView'
import { RackBoard } from './Rack'
import { TOUCH_LIFT, buzz, ghostPos, ghostTransform, moveGhost, overRack, trackPointer } from './drag'
import { COLS, WIDE_COLS, type Rack, autoSort, emptyRack, groupsOf, reflowRack, syncRack } from './rackLogic'
import { RulesDialog, FirstRunTip } from './RulesDialog'
import { Confetti } from './Confetti'
import { sfx, soundOn, setSoundOn } from './sound'

// Phones in landscape and desktop-sized windows have room for 14 slots per rack row.
const LANDSCAPE_Q = '(orientation: landscape) and (max-height: 520px), (min-width: 900px)'

/** Wiring for an online game: the server's masked game view plus ways to act on it. */
export interface Online {
  game: GameState
  seat: number
  target: number
  history: number[][]
  error: string
  isHost: boolean
  /** Per seat: is that player's connection up? */
  connected: boolean[]
  /** Used to remember your rack layout across a refresh. */
  code: string
  send: (move: Move) => void
  nextRound: () => void
  newGame: () => void
}

const rackKey = (code: string) => `rummy45:rack:${code}`
function loadRack(code: string, cols: number): Rack | null {
  try {
    const r = JSON.parse(localStorage.getItem(rackKey(code)) ?? 'null')
    if (Array.isArray(r) && r.length === emptyRack(cols).length) return r
  } catch { /* ignore */ }
  return null
}

const SAVE_KEY = 'rummy45:save:v1'
interface Saved { v: 1; game: GameState | null; rules: RuleConfig; botCount: number; target: number; level: BotLevel; history: number[][]; rack: Rack; cols?: number }
/** The game in progress survives a reload or iOS dropping the tab. A ?seed= link always starts fresh. */
function loadSave(): Saved | null {
  try {
    if (new URLSearchParams(location.search).has('seed')) return null
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null') as Saved | null
    return s && s.v === 1 && (s.game === null || Array.isArray(s.game.players)) ? s : null
  } catch { return null }
}

export function App({ online, onPlayOnline }: { online?: Online; onPlayOnline?: () => void }) {
  const HUMAN = online ? online.seat : 0
  const [saved] = useState(() => (online ? null : loadSave())) // an online game is never restored from a local save
  // 12 slots per row, 14 on landscape phones (spare slots for gaps); tile size scales with the screen.
  const [wide, setWide] = useState(() => matchMedia(LANDSCAPE_Q).matches)
  const cols = wide ? WIDE_COLS : COLS
  const [rules, setRules] = useState<RuleConfig>(saved?.rules ?? DEFAULT_RULES)
  const [botCount, setBotCount] = useState(saved?.botCount ?? 1)
  const [localTarget, setTarget] = useState(saved?.target ?? 200) // play to this many points; 0 = a single round
  // Points per finished round, one row per round, for the scoreboard.
  const [localHistory, setHistory] = useState<number[][]>(saved?.history ?? [])
  const [level, setLevel] = useState<BotLevel>(saved?.level ?? 'normal')
  const [localGame, setGame] = useState<GameState | null>(saved?.game ?? null)
  const game = online ? online.game : localGame
  const target = online ? online.target : localTarget
  const history = online ? online.history : localHistory
  const [rack, setRack] = useState<Rack>(() => {
    // A saved rack is re-laid for today's column count. Saves from older builds did not record it
    // (and could be scrambled by a rotation bug), so those start from a fresh layout instead.
    if (online) return loadRack(online.code, cols) ?? emptyRack(cols)
    const r = saved?.rack
    return r && saved?.cols && r.length >= saved.cols * 2 ? reflowRack(r, saved.cols, cols) : emptyRack(cols)
  }) // where the player has put each tile
  const [selected, setSelected] = useState<number[]>([])
  const [error, setError] = useState('')
  const botRun = useRef(0)
  // Undo: states from earlier in your current turn, after the stock draw (which is hidden information).
  const [undoStack, setUndoStack] = useState<GameState[]>([])
  // What just happened on the table, for a short highlight. `n` restarts the CSS animation.
  // A tile (or pile) being dragged, for the floating ghost and the highlighted drop zones.
  const [dragView, setDragView] = useState<{ ids: number[]; x: number; y: number; w: number; h: number; touch: boolean; target: string | null; pile?: 'stock' | 'discard' } | null>(null)
  const justDragged = useRef(false)
  // The ghost moves by transform (moveGhost); React state only changes when something discrete does.
  const driveDrag = (d: NonNullable<typeof dragView> | null) => {
    if (d) moveGhost(d.x, d.y)
    setDragView((p) => (p && d && p.pile === d.pile && p.target === d.target && p.w === d.w && p.h === d.h && p.touch === d.touch && p.ids.length === d.ids.length && p.ids.every((x, i) => x === d.ids[i]) ? p : d))
  }
  const prevCols = useRef(cols)
  const pilesRef = useRef<HTMLDivElement>(null)
  const discardCount = game?.discard.length ?? 0
  // Keep the newest discard in view when the pile is taller than the table.
  useEffect(() => {
    const el = pilesRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [discardCount, wide, !!game])
  // The rack can still be growing (3rd row) after the pile scrolled: follow any size change.
  useEffect(() => {
    const el = pilesRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => { el.scrollTop = el.scrollHeight })
    ro.observe(el)
    return () => ro.disconnect()
  }, [wide, !!game])
  const [layoutCols, setLayoutCols] = useState(cols) // the column count the rack is currently laid out for (saved with it)
  useEffect(() => {
    const mq = matchMedia(LANDSCAPE_Q)
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  // Rotating the phone re-lays the rack for the new column count.
  useEffect(() => {
    const from = prevCols.current // read before updating: the setRack callback runs later
    prevCols.current = cols
    if (from !== cols) { setRack((r) => reflowRack(r, from, cols)); setLayoutCols(cols) }
  }, [cols])
  const [confirmNew, setConfirmNew] = useState(false)
  const [showRules, setShowRules] = useState(false)
  const [showLog, setShowLog] = useState(false)
  const [sound, setSound] = useState(soundOn)
  const [speed, setSpeed] = useState<'slow' | 'normal' | 'fast'>(() => { try { const v = localStorage.getItem('rummy45:speed'); return v === 'slow' || v === 'fast' ? v : 'normal' } catch { return 'normal' } })
  const pace = { slow: 1.7, normal: 1, fast: 0.35 }[speed]

  useEffect(() => {
    if (online) return
    try {
      if (game) localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 1, game, rules, botCount, target, level, history, rack, cols: layoutCols } satisfies Saved))
      else localStorage.removeItem(SAVE_KEY)
    } catch { /* private mode or full: just don't save */ }
  }, [game, rules, botCount, target, level, history, rack, layoutCols])
  const leaveGame = () => { botRun.current++; setConfirmNew(false); setUndoStack([]); if (online) online.newGame(); else setGame(null) }
  const [fresh, setFresh] = useState<{ ids: number[]; text: string; who: number; n: number } | null>(null)

  const start = () => {
    const names = [{ name: 'You', isBot: new URLSearchParams(location.search).has('auto') /* ?auto: watch bots play */ }, ...Array.from({ length: botCount }, (_, i) => ({ name: `Bot ${i + 1}`, isBot: true }))]
    const seedParam = new URLSearchParams(location.search).get('seed') // ?seed=123 replays a deal
    setGame(newGame(names, seedParam ? +seedParam : Math.floor(Math.random() * 1e9), rules))
    setSelected([]); setRack(emptyRack(cols)); setError(''); setUndoStack([]); setFresh(null); setHistory([])
  }

  // The rack always matches the hand: new tiles land after the last one, tiles you placed stay put.
  const me = game?.players[HUMAN]
  const tileMap = useMemo(() => new Map((me?.hand ?? []).map((t) => [t.id, t])), [me])
  const view = useMemo(() => syncRack(rack, (me?.hand ?? []).map((t) => t.id)), [rack, me])
  const groups = useMemo(() => groupsOf(view, cols), [view, cols])

  const play = (move: Move, player = HUMAN): boolean => {
    if (!game) return false
    if (online) { online.send(move); setSelected([]); setError(''); return true }
    const r = applyMove(game, player, move)
    if (!r.ok) { setError(r.error); return false }
    setError('')
    if (player === HUMAN) setUndoStack(move.type === 'draw' || move.type === 'discard' ? [] : (u) => [...u, game])
    setGame(r.state)
    setSelected([])
    if (move.type !== 'draw') flash(game, r.state, player)
    else sfx('draw')
    return true
  }

  /** Highlight what a move put on the table or the discard pile. */
  const flash = (before: GameState, after: GameState, who: number) => {
    const ids = [
      ...Object.keys(after.placedBy).map(Number).filter((id) => before.placedBy[id] !== after.placedBy[id]),
      ...(after.discard.length > before.discard.length ? [after.discard.at(-1)!.id] : []),
    ]
    setFresh({ ids, text: after.log.at(-1) ?? '', who, n: Date.now() })
    if (after.phase !== 'roundOver') {
      const opened = after.players[who].opened && !before.players[who].opened
      sfx(opened ? 'open' : after.discard.length > before.discard.length ? 'discard' : after.melds.length !== before.melds.length || ids.length ? 'meld' : 'draw')
    }
  }

  const undo = () => {
    const prev = undoStack.at(-1)
    if (!prev) return
    setUndoStack(undoStack.slice(0, -1))
    setGame(prev)
    setSelected([]); setError(''); setFresh(null)
  }

  // Online: show what the other players just did, remember the rack, and surface the server's complaints.
  const prevGame = useRef<GameState | null>(null)
  useEffect(() => {
    if (!online) return
    const prev = prevGame.current
    if (prev && prev.round === online.game.round && prev.log.length < online.game.log.length) flash(prev, online.game, prev.current)
    prevGame.current = online.game
  }, [online?.game]) // eslint-disable-line
  useEffect(() => { if (online?.error) setError(online.error) }, [online?.error])
  useEffect(() => { if (online) localStorage.setItem(rackKey(online.code), JSON.stringify(rack)) }, [rack]) // eslint-disable-line

  // Bots take their turns one move at a time so you can follow along.
  useEffect(() => {
    if (online) return
    if (!game || game.phase === 'roundOver') return
    const cur = game.players[game.current]
    if (!cur.isBot) return
    const token = ++botRun.current
    const moves = planTurn(game, game.current, level)
    let s = game
    const player = game.current
    let i = 0
    const step = () => {
      if (token !== botRun.current) return
      if (i >= moves.length) return
      const r = applyMove(s, player, moves[i++])
      if (!r.ok) { console.error('bot move failed', r.error); return }
      flash(s, r.state, player)
      s = r.state
      setGame(s)
      setTimeout(step, 750 * pace)
    }
    const t = setTimeout(step, 700 * pace)
    return () => clearTimeout(t)
  }, [game?.current, game?.round, game?.phase === 'roundOver']) // eslint-disable-line

  // A short jingle when the round ends.
  useEffect(() => {
    if (game?.phase !== 'roundOver' || !game.result) return
    const pts = game.result.points
    sfx(pts[HUMAN] >= Math.max(...pts) ? 'win' : 'lose')
  }, [game?.phase, game?.round]) // eslint-disable-line

  // Record each finished round once.
  useEffect(() => {
    if (!online && game?.phase === 'roundOver' && game.result) {
      const round = game.round, pts = game.result.points
      setHistory((h) => (h.length >= round ? h : [...h, pts]))
    }
  }, [game?.phase, game?.round]) // eslint-disable-line

  if (!game || !me) {
    return (
      <div className="setup">
        <h1>Rummy 45 <button className="help-btn" onClick={() => setShowRules(true)} aria-label="Rules">?</button></h1>
        <p className="intro">Romanian tile rummy. Open with 45 points and a run, then meld, extend, swap jokers and close.</p>
        <label>Opponents
          <select value={botCount} onChange={(e) => setBotCount(+e.target.value)}>
            <option value={1}>1 bot</option><option value={2}>2 bots</option><option value={3}>3 bots</option>
          </select>
        </label>
        <label>Bot level
          <select value={level} onChange={(e) => setLevel(e.target.value as BotLevel)}>
            <option value="easy">Easy</option><option value="normal">Normal</option>
          </select>
        </label>
        <label>Bot speed
          <select value={speed} onChange={(e) => { const v = e.target.value as 'slow' | 'normal' | 'fast'; setSpeed(v); try { localStorage.setItem('rummy45:speed', v) } catch { /* ignore */ } }}>
            <option value="slow">Slow</option><option value="normal">Normal</option><option value="fast">Fast</option>
          </select>
        </label>
        <label>Play to
          <select value={target} onChange={(e) => setTarget(+e.target.value)}>
            <option value={0}>One round</option><option value={100}>100 points</option>
            <option value={200}>200 points</option><option value={300}>300 points</option>
          </select>
        </label>
        <label>Points to open
          <select value={rules.openingPoints} onChange={(e) => setRules({ ...rules, openingPoints: +e.target.value })}>
            <option value={45}>45</option><option value={50}>50</option>
          </select>
        </label>
        <label>Taking from the discard
          <select value={rules.takeDiscard} onChange={(e) => setRules({ ...rules, takeDiscard: e.target.value as RuleConfig['takeDiscard'] })}>
            <option value="meld">House rule: must meld it</option>
            <option value="opened">Only after you have opened</option>
            <option value="always">Anyone, no strings attached</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={rules.handPenalty} onChange={(e) => setRules({ ...rules, handPenalty: e.target.checked })} /> Subtract tiles left in hand</label>
        <button className="primary" onClick={start}>Deal</button>
        {onPlayOnline && <button onClick={onPlayOnline}>Play with friends online</button>}
        {showRules && <RulesDialog rules={rules} onClose={() => setShowRules(false)} />}
      </div>
    )
  }

  const myTurn = game.current === HUMAN && game.phase !== 'roundOver'
  const canDraw = myTurn && game.phase === 'draw'
  const canAct = myTurn && game.phase === 'play'
  /** May the player take the discard at this index (0 = first discarded)? Mirrors the engine's rules. */
  const canTakeAt = (i: number) => {
    if (!canDraw || !game.discard.length) return false
    const last = game.discard.length - 1
    const mode = game.rules.takeDiscard
    if (mode === 'opened') return me.opened && i === last
    if (mode === 'always') return i === last
    return i === last || (me.opened && i > 0)
  }
  const canTakeDiscard = game.discard.length > 0 && canTakeAt(game.discard.length - 1)
  const owedDiscard = canAct && game.rules.takeDiscard === 'meld' && game.turn.tookDiscard !== null && me.hand.some((t) => t.id === game.turn.tookDiscard)
  const isFresh = (id: number) => !!fresh && fresh.ids.includes(id)
  // Groups on the rack: neighbouring tiles in a row. Valid ones can be melded straight from the rack.
  const info = groups.map((g) => {
    const ts = g.ids.map((id) => tileMap.get(id)!)
    const a = ts.length >= 3 ? arrangeTiles(ts) : null
    return { g, a, value: a ? openingValue(a) : 0 }
  })
  const validGroups = info.filter((i) => i.a)
  const openTotal = validGroups.reduce((n, i) => n + i.value, 0)
  const hasRun = validGroups.some((i) => i.a!.kind === 'run')
  const canOpen = canAct && !me.opened && openTotal >= game.rules.openingPoints && (!game.rules.openingNeedsRun || hasRun)

  // Tiles in a valid run or set get a green edge on the rack.
  const validIds = new Set(validGroups.flatMap((i) => i.g.ids))

  /** Meld every valid group on the rack, one after the other, stopping at the first the rules refuse. */
  const meldAll = () => {
    if (online) { for (const i of validGroups) online.send({ type: 'meld', tiles: i.g.ids }); return }
    let s = game
    for (const i of validGroups) {
      const r = applyMove(s, HUMAN, { type: 'meld', tiles: i.g.ids })
      if (!r.ok) { setError(r.error); break }
      s = r.state
    }
    if (s !== game) { setUndoStack((u) => [...u, game]); flash(game, s, HUMAN); setGame(s); setSelected([]); if (s.log.length > game.log.length) setError('') }
  }
  /** What dropping these tiles on a zone would do: one move, or why not. */
  const planDrop = (target: string, ids: number[]): { move: Move } | { error: string } => {
    if (!canAct) return { error: myTurn ? 'Draw first.' : 'Wait for your turn.' }
    const attempt = (m: Move) => { const r = applyMove(game, HUMAN, m); return r.ok ? null : r.error }
    if (target === 'discard') {
      if (ids.length !== 1) return { error: 'Drop one tile on the discard pile.' }
      const m: Move = { type: 'discard', tile: ids[0] }
      const err = attempt(m)
      return err ? { error: err } : { move: m }
    }
    if (target.startsWith('meld:')) {
      const meldId = +target.slice(5)
      const meld = game.melds.find((m) => m.id === meldId)
      if (!meld) return { error: 'No such meld.' }
      const add: Move = { type: 'add', meldId, tiles: ids }
      const err = attempt(add)
      if (!err) return { move: add }
      if (ids.length === 1 && meld.slots.some((sl) => isJoker(sl.tile))) {
        const swap: Move = { type: 'swapJoker', meldId, tile: ids[0] }
        if (!attempt(swap)) return { move: swap }
      }
      return { error: err }
    }
    // Dropped on the table: open, or meld the group the tile belongs to (or the selected tiles).
    if (!me.opened) {
      if (!canOpen) return { error: `Opening needs ${game.rules.openingPoints} points${game.rules.openingNeedsRun ? ' and a run' : ''}; you have ${openTotal}.` }
      return { move: { type: 'open', melds: validGroups.map((i) => i.g.ids) } }
    }
    const group = ids.length > 1 ? ids : validGroups.find((i) => i.g.ids.includes(ids[0]))?.g.ids
    if (!group) return { error: 'Drag a tile from a green-edged group, or select the tiles of a meld first.' }
    const m: Move = { type: 'meld', tiles: group }
    const err = attempt(m)
    return err ? { error: err } : { move: m }
  }
  const dropOut = (target: string, ids: number[]) => {
    const plan = planDrop(target, ids)
    if ('error' in plan) { setError(plan.error); buzz(30); return }
    play(plan.move)
    buzz(14)
  }
  const dropState = (zone: string) => {
    if (!dragView || dragView.pile) return ''
    if (dragView.target !== zone) return ' drop-cand'
    return 'error' in planDrop(zone, dragView.ids) ? ' drop-cand drop-bad' : ' drop-cand drop-ok'
  }

  /** Drag the stock (draw) or the top discard (take it) onto the rack. A tap still works too. */
  const pileDrag = (e: React.PointerEvent, pile: 'stock' | 'discard', ids: number[], enabled: boolean, index?: number) => {
    if (!enabled || e.button !== 0) return
    const touch = e.pointerType !== 'mouse'
    const lift = touch ? TOUCH_LIFT : 0
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    trackPointer(e, {
      onMove: (x, y) => driveDrag({ ids, x, y: y - lift, w: box.width, h: box.height, touch, target: overRack(x, y - lift) ? 'rack' : null, pile }),
      onEnd: (x, y, moved, cancelled) => {
        driveDrag(null)
        if (!moved) return
        justDragged.current = true
        setTimeout(() => { justDragged.current = false }, 50)
        if (!cancelled && overRack(x, y - lift)) { play(pile === 'stock' ? { type: 'draw' } : { type: 'takeDiscard', index }); buzz(14) }
      },
    })
  }

  const toggle = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  const open = () => play({ type: 'open', melds: validGroups.map((i) => i.g.ids) })
  const discard = () => {
    if (selected.length !== 1) return setError('Click exactly one tile to discard.')
    play({ type: 'discard', tile: selected[0] })
  }
  const add = (meldId: number) => {
    if (!selected.length) return setError('Click tile(s) in your hand first.')
    play({ type: 'add', meldId, tiles: selected })
  }
  const swap = (meldId: number) => play({ type: 'swapJoker', meldId, tile: selected[0] })

  const status = game.phase === 'roundOver' ? 'Round over'
    : !myTurn ? `${game.players[game.current].name} is playing…`
    : canDraw ? (canTakeDiscard && game.rules.takeDiscard === 'meld' ? (me.opened ? 'Draw, or take a discard to meld.' : 'Draw, or take the last discard to meld.') : 'Your turn: draw or take the discard.')
    : owedDiscard ? 'You took the discard: use the highlighted tile in a meld, then discard.'
    : me.opened ? 'Meld, add, then discard.'
    : canOpen ? 'You can open!'
    : `Open: ${game.rules.openingPoints} pts${game.rules.openingNeedsRun ? ' + a run' : ''} · you have ${openTotal}`

  return (
    <div className="table">
      <header>
        <strong>Round {game.round}</strong>
        <span className="trump">Trump: <TileView tile={game.trump} small /></span>
        {game.double && <span className="badge">Double round</span>}
        {game.phase !== 'roundOver' && (
          <span className={'turn-chip' + (myTurn ? ' yours' : '')}>{myTurn ? 'Your turn' : `${game.players[game.current].name}…`}</span>
        )}
        <button className="help-btn" onClick={() => setShowLog(true)} aria-label="Scores and log" title="Scores and log">≡</button>
        <button className="help-btn" onClick={() => setShowRules(true)} aria-label="Rules">?</button>
        {(!online || online.isHost) && <button onClick={() => (game.phase === 'roundOver' ? leaveGame() : setConfirmNew(true))}>{online ? 'Lobby' : 'New game'}</button>}
      </header>

      <section className="opponents">
        {game.players.map((p, i) => (
          <div key={i} className={'opp' + (i === HUMAN ? ' me' : '') + (game.current === i && game.phase !== 'roundOver' ? ' active' : '')}>
            <div><strong>{p.name}</strong> {online && i !== HUMAN && !p.isBot && !online.connected[i] && <span className="badge offline">offline</span>} {p.opened && <span className="badge">opened</span>}</div>
            {i !== HUMAN && <div className="backs">{p.hand.map((t) => <span key={t.id} className="back" />)}</div>}
            <div className="muted">{p.hand.length}<span className="tw"> tiles</span> · <b>{p.total}</b><span className="tw"> pts</span></div>
          </div>
        ))}
      </section>

      <div className="toast-slot">{fresh && fresh.who !== HUMAN && <div key={fresh.n} className="toast">{fresh.text}</div>}</div>

      <div className="middle-wrap">
      <FirstRunTip rules={game.rules} onRules={() => setShowRules(true)} />
      <section className={'middle' + dropState('table')} data-drop="table">
        <div className="piles" ref={pilesRef}>
          <button
            className="pile stock"
            disabled={!canDraw || !game.stock.length}
            onPointerDown={(e) => pileDrag(e, 'stock', [], canDraw && game.stock.length > 0)}
            onClick={() => { if (!justDragged.current) play({ type: 'draw' }) }}
          >
            Stock<br /><b>{game.stock.length}</b>
          </button>
          <div className={'pile discard-zone' + dropState('discard')} data-drop="discard">
            <div className="muted">Discard</div>
            {game.discard.length ? (
              <div className="fan">
                {game.discard.map((t, i) => {
                  const can = canTakeAt(i)
                  return (
                    <TileView
                      key={t.id}
                      small
                      fresh={isFresh(t.id)}
                      tile={t}
                      className={canDraw && !can ? 'dim' : undefined}
                      onClick={can ? () => { if (!justDragged.current) play({ type: 'takeDiscard', index: i }) } : undefined}
                      onPointerDown={(e) => pileDrag(e, 'discard', [t.id], can, i)}
                    />
                  )
                })}
              </div>
            ) : <div className="empty">empty</div>}
          </div>
        </div>
        <div className="melds">
          {game.melds.length === 0 && <div className="muted">No melds on the table yet.</div>}
          {game.melds.map((m) => {
            const hasJoker = m.slots.some((s) => isJoker(s.tile))
            const canSwap = canAct && me.opened && selected.length === 1 && hasJoker && applyMove(game, HUMAN, { type: 'swapJoker', meldId: m.id, tile: selected[0] }).ok
            const canAdd = canAct && me.opened && selected.length > 0
            return (
              <div key={m.id} className={'meld' + (canAdd ? ' can-add' : '') + dropState(`meld:${m.id}`)} data-drop={`meld:${m.id}`} onClick={canAdd ? () => add(m.id) : undefined}>
                <div className="meld-owner">{game.players[m.owner].name}</div>
                <div className="meld-tiles">
                  {m.slots.map((s) => (
                    <TileView key={s.tile.id} tile={s.tile} small fresh={isFresh(s.tile.id)} standsFor={isJoker(s.tile) ? `${s.color} ${s.num === 14 ? 1 : s.num}` : undefined} />
                  ))}
                </div>
                {canSwap && <button className="swap" onClick={(e) => { e.stopPropagation(); swap(m.id) }}>Swap joker</button>}
              </div>
            )
          })}
        </div>
      </section>
      {canOpen && <button className="primary open-btn" onClick={open}>Open · {openTotal}</button>}
      {/* Landscape has no status row: refusals and Undo float over the table instead. */}
      {error && <div className="err-float">{error}</div>}
      {myTurn && undoStack.length > 0 && <button className="undo-float" onClick={undo}>↶ Undo</button>}
      <div className="sort-float">
        <button onClick={() => setRack(autoSort(me.hand, 'runs', cols))} title="Group by colour, in number order">Colour</button>
        <button onClick={() => setRack(autoSort(me.hand, 'sets', cols))} title="Group by number">Number</button>
      </div>
      </div>

      <section className="mine">
        <div className="status">
          <span className={'status-text' + (error ? ' error' : '')}>{error || status}</span>
          <span className="sorts">
            {myTurn && undoStack.length > 0 && <button className="undo" onClick={undo} title="Undo your last move">↶ Undo</button>}
            <button onClick={() => setRack(autoSort(me.hand, 'runs', cols))} title="Group by colour, in number order">Colour</button>
            <button onClick={() => setRack(autoSort(me.hand, 'sets', cols))} title="Group by number">Number</button>
          </span>
        </div>
        <div className={'rack-zone' + (dragView?.pile && dragView.target === 'rack' ? ' drop-ok' : dragView?.pile ? ' drop-cand' : '')}>
        <RackBoard
          rack={view}
          tiles={tileMap}
          selected={selected}
          validIds={validIds}
          canSelect={canAct}
          highlightId={owedDiscard ? game.turn.tookDiscard : null}
          cols={cols}
          onChange={setRack}
          onToggle={toggle}
          onDrag={driveDrag}
          onDropOut={dropOut}
        />
        </div>
        <div className="log">{game.log.slice(-4).map((l, i) => <div key={i}>{l}</div>)}</div>
      </section>

      {dragView && (
        <div className={'drag-ghost' + (dragView.touch ? ' touch' : '')} style={{ transform: ghostTransform(ghostPos.x, ghostPos.y), '--gw': dragView.w + 'px', '--gh': dragView.h + 'px' } as React.CSSProperties}>
          {dragView.pile === 'stock' ? <span className="ghost-back" /> : dragView.ids.slice(0, 4).map((id) => {
            const t = tileMap.get(id) ?? game.discard.find((d) => d.id === id)
            return t ? <TileView key={id} tile={t} onClick={() => {}} /> : null
          })}
          {dragView.ids.length > 1 && <span className="ghost-count">{dragView.ids.length}</span>}
        </div>
      )}

      {showRules && <RulesDialog rules={game.rules} onClose={() => setShowRules(false)} />}

      {showLog && (
        <div className="overlay" onClick={() => setShowLog(false)}>
          <div className="dialog logdlg" onClick={(e) => e.stopPropagation()}>
            <h2>Scores</h2>
            <table className="board" ref={(el) => { if (el) el.scrollLeft = el.scrollWidth }}>
              <thead><tr><th />{history.map((_, r) => <th key={r} className="r">R{r + 1}</th>)}<th className="r">Total</th></tr></thead>
              <tbody>
                {game.players.map((p, i) => (
                  <tr key={i}><td><strong>{p.name}</strong></td>{history.map((pts, r) => <td key={r} className="r">{pts[i]}</td>)}<td className="r"><b>{p.total}</b></td></tr>
                ))}
              </tbody>
            </table>
            <h3>Moves this round</h3>
            <div className="logfull">{[...game.log].reverse().map((l, i) => <div key={i}>{l}</div>)}</div>
            <div className="dialog-actions">
              <button onClick={() => { const v = !sound; setSound(v); setSoundOn(v); if (v) sfx('turn') }}>{sound ? '🔊 Sound on' : '🔇 Sound off'}</button>
              <button className="primary" onClick={() => setShowLog(false)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {confirmNew && (
        <div className="overlay" onClick={() => setConfirmNew(false)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h2>{online ? 'End this game for everyone?' : 'Leave this game?'}</h2>
            <div className="muted">{online ? 'Everyone goes back to the lobby.' : 'Your game in progress will be lost.'}</div>
            <div className="dialog-actions">
              <button onClick={() => setConfirmNew(false)}>Keep playing</button>
              <button className="primary" onClick={leaveGame}>{online ? 'Back to lobby' : 'New game'}</button>
            </div>
          </div>
        </div>
      )}

      {game.phase === 'roundOver' && game.result && (() => {
        const totals = game.players.map((p) => p.total)
        const top = Math.max(...totals)
        const leaders = totals.filter((t) => t === top).length
        const over = (target === 0 || top >= target) && leaders === 1
        const ranking = game.players.map((p, i) => ({ p, i })).sort((a, b) => b.p.total - a.p.total)
        const rows = history.length ? history : [game.result.points]
        return (
          <div className="overlay">
            <div className="dialog">
              {over && ranking[0].i === HUMAN && <Confetti />}
              <h2>
                {over ? `${ranking[0].p.name} ${ranking[0].i === HUMAN ? 'win' : 'wins'} the game!`
                  : game.result.closer === null ? 'Round over' : `${game.players[game.result.closer].name} closed the round`}
              </h2>
              {!over && target > 0 && <div className="muted">First to {target} points. {leaders > 1 && top >= target ? 'Tied at the top, so one more round.' : ''}</div>}
              <table className="board" ref={(el) => { if (el) el.scrollLeft = el.scrollWidth }}>
                <thead>
                  <tr><th />{rows.map((_, r) => <th key={r} className="r">R{r + 1}</th>)}<th className="r">Total</th></tr>
                </thead>
                <tbody>
                  {game.players.map((p, i) => (
                    <tr key={i}>
                      <td><strong>{p.name}</strong></td>
                      {rows.map((pts, r) => <td key={r} className={'r' + (r === rows.length - 1 ? ' now' : '')}>{pts[i]}</td>)}
                      <td className="r"><b>{p.total}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="muted lines">
                {game.players.map((p, i) => <div key={i}><b>{p.name}:</b> {game.result!.lines[i].join(' · ') || 'No points'}</div>)}
              </div>
              <div className="dialog-actions">{over
                ? (!online || online.isHost) && <button className="primary" onClick={leaveGame}>{online ? 'Back to lobby' : 'New game'}</button>
                : online
                  ? online.isHost ? <button className="primary" onClick={() => { setSelected([]); online.nextRound() }}>Next round</button> : <div className="muted">Waiting for the host to start the next round…</div>
                  : <button className="primary" onClick={() => { setSelected([]); setUndoStack([]); setGame(deal(game)) }}>Next round</button>}</div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}
