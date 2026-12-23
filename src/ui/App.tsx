import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { DEFAULT_RULES, type GameState, type Move, type RuleConfig, applyMove, deal, newGame } from '../engine/game'
import { msg } from '../i18n/msg'
import { arrange, arrangeTiles, openingValue, pinned } from '../engine/melds'
import { type BotLevel, planTurn } from '../engine/bot'
import { type Tile, isJoker } from '../engine/tiles'
import { TileView } from './TileView'
import { RackBoard } from './Rack'
import { TOUCH_LIFT, buzz, ghostPos, ghostTransform, moveGhost, overRack, trackPointer } from './drag'
import { COLS, ROWS, TALL_ROWS, WIDE_COLS, type IsMeld, type Rack, autoSort, emptyRack, groupsOf, pickGroups, reflowRack, syncRack } from './rackLogic'
import { RulesDialog } from './RulesDialog'
import { Confetti } from './Confetti'
import { sfx, soundOn, setSoundOn, unlockAudio } from './sound'
import { t, tr, YOU, useLang } from '../i18n'
import { LangPicker } from './LangPicker'
import { ThemePicker } from './ThemePicker'
import { TargetPicker } from './TargetPicker'
import { DEFAULT_TARGET } from '../engine/target'
import { DiscardsSheet } from './DiscardsSheet'

// Phones in landscape and desktop-sized windows have room for 14 slots per rack row.
/** How many of the newest discards stay on the table; the rest are one tap away in the Discards sheet. */
const STRIP = 8
/** How long a refusal stays on screen; matches the err-fade animation. */
const ERROR_MS = 5000
const LANDSCAPE_Q = '(orientation: landscape) and (max-height: 520px), (min-width: 900px)'

/** Wiring for an online game: the server's masked game view plus ways to act on it. */
export interface Online {
  game: GameState
  seat: number
  target: number
  history: number[][]
  error: string
  /** Goes up with every refusal, so the same message twice in a row still shows. */
  errorCount: number
  isHost: boolean
  /** Per seat: is that player's connection up? */
  connected: boolean[]
  /** Used to remember your rack layout across a refresh. */
  code: string
  send: (move: Move) => void
  canUndo: boolean
  undo: () => void
  nextRound: () => void
  newGame: () => void
}

const rackKey = (code: string) => `rummy45:rack:${code}`
function loadRack(code: string): { rack: Rack; cols: number } | null {
  try {
    const s = JSON.parse(localStorage.getItem(rackKey(code)) ?? 'null') as { rack: Rack; cols: number } | null
    if (s && Array.isArray(s.rack) && s.cols) return s
  } catch { /* ignore */ }
  return null
}

const SAVE_KEY = 'rummy45:save:v1'
interface Saved { v: 1; game: GameState | null; rules: RuleConfig; botCount: number; target: number; level: BotLevel; history: number[][]; rack: Rack; cols?: number; undo?: GameState[] }
/** The game in progress survives a reload or iOS dropping the tab. A ?seed= link always starts fresh. */
function loadSave(): Saved | null {
  try {
    if (new URLSearchParams(location.search).has('seed')) return null
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null') as Saved | null
    return s && s.v === 1 && (s.game === null || Array.isArray(s.game.players)) ? s : null
  } catch { return null }
}

export function App({ online, onPlayOnline }: { online?: Online; onPlayOnline?: () => void }) {
  useLang() // re-render when the language changes
  const HUMAN = online ? online.seat : 0
  const [step, setStep] = useState<'home' | 'bots'>('home')
  const [saved] = useState(() => (online ? null : loadSave())) // an online game is never restored from a local save
  // Landscape/desktop: 2 rows of 14. Portrait: 3 rows of 10; tile size scales with the screen.
  const [wide, setWide] = useState(() => matchMedia(LANDSCAPE_Q).matches)
  const cols = wide ? WIDE_COLS : COLS
  const [rules, setRules] = useState<RuleConfig>(saved?.rules ?? DEFAULT_RULES)
  const [botCount, setBotCount] = useState(saved?.botCount ?? 1)
  const [localTarget, setTarget] = useState(saved?.target ?? DEFAULT_TARGET) // play to this many points; NO_LIMIT = never ends; 0 = one round (old saves)
  // Points per finished round, one row per round, for the scoreboard.
  const [localHistory, setHistory] = useState<number[][]>(saved?.history ?? [])
  const [level, setLevel] = useState<BotLevel>(saved?.level ?? 'normal')
  const [localGame, setGame] = useState<GameState | null>(saved?.game ?? null)
  const game = online ? online.game : localGame
  const target = online ? online.target : localTarget
  // Rack rows follow the hand: a spare row for rearranging, but no empty shelves eating the table.
  const handN = game?.players[HUMAN]?.hand.length ?? 15
  const rows = wide ? (handN <= 10 ? 1 : ROWS) : (handN <= 10 ? 2 : TALL_ROWS)
  const history = online ? online.history : localHistory
  const me = game?.players[HUMAN]
  const tileMap = useMemo(() => new Map((me?.hand ?? []).map((t) => [t.id, t])), [me])
  /** Is this rack group a finished run or set? */
  const isMeld: IsMeld = (ids) => {
    const ts = ids.map((id) => tileMap.get(id))
    return ts.every((t) => !!t) && !!arrangeTiles(ts as Tile[])
  }
  const [rack, setRack] = useState<Rack>(() => {
    // A saved rack is re-laid for today's column count. Saves from older builds did not record it
    // (and could be scrambled by a rotation bug), so those start from a fresh layout instead.
    const s = online ? loadRack(online.code) : saved
    if (!s?.rack?.length || !s.cols) return emptyRack(cols, rows)
    const hand = (me?.hand ?? []).map((t) => t.id)
    return reflowRack(s.rack.map((id) => (id !== null && hand.includes(id) ? id : null)), s.cols, cols, rows, isMeld)
  }) // where the player has put each tile
  const [selected, setSelected] = useState<number[]>([])
  // Why a move was refused. Fades by itself; `n` restarts the fade when the same message comes twice.
  const [error, setErrorState] = useState({ text: '', n: 0 })
  const setError = (text: string) => setErrorState((e) => (text || e.text ? { text, n: e.n + 1 } : e))
  useEffect(() => {
    if (!error.text) return
    const id = setTimeout(() => setError(''), ERROR_MS)
    return () => clearTimeout(id)
  }, [error])
  const botRun = useRef(0)
  // Undo: states from earlier in your current turn, after the stock draw (which is hidden information).
  const [undoStack, setUndoStack] = useState<GameState[]>(saved?.undo ?? [])
  // What just happened on the table, for a short highlight. `n` restarts the CSS animation.
  // A tile (or pile) being dragged, for the floating ghost and the highlighted drop zones.
  const [dragView, setDragView] = useState<{ ids: number[]; x: number; y: number; w: number; h: number; touch: boolean; target: string | null; pile?: 'stock' | 'discard' } | null>(null)
  const justDragged = useRef(false)
  // The ghost moves by transform (moveGhost); React state only changes when something discrete does.
  const driveDrag = (d: NonNullable<typeof dragView> | null) => {
    if (d) moveGhost(d.x, d.y)
    setDragView((p) => (p && d && p.pile === d.pile && p.target === d.target && p.w === d.w && p.h === d.h && p.touch === d.touch && p.ids.length === d.ids.length && p.ids.every((x, i) => x === d.ids[i]) ? p : d))
  }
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
  // The rack always matches the hand: new tiles land after the last one, tiles you placed stay put.
  const view = useMemo(() => syncRack(rack, (me?.hand ?? []).map((t) => t.id), layoutCols, isMeld), [rack, me, layoutCols]) // eslint-disable-line
  useEffect(() => {
    const mq = matchMedia(LANDSCAPE_Q)
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  // Rotating the phone, or a hand that grew or shrank past 10 tiles, changes the board under the tiles.
  // The layout from before is remembered: going back restores it, unless you moved a tile in between.
  const lastFit = useRef<{ from: Rack; fromCols: number; to: Rack } | null>(null)
  useLayoutEffect(() => {
    if (!me || (layoutCols === cols && rack.length === cols * rows)) return
    const back = lastFit.current
    let next: Rack
    if (back && back.to === rack && back.fromCols === cols && back.from.length === cols * rows) next = back.from
    else if (layoutCols === cols && rack.length < cols * rows) next = [...rack, ...Array<null>(cols * rows - rack.length).fill(null)]
    else next = reflowRack(view, layoutCols, cols, rows, isMeld)
    if (next === view) return // a row can't go without breaking up a group: keep it for now
    lastFit.current = { from: rack, fromCols: layoutCols, to: next }
    setRack(next); setLayoutCols(cols)
  }, [cols, rows, handN]) // eslint-disable-line
  const [confirmNew, setConfirmNew] = useState(false)
  const [showRules, setShowRules] = useState(false)
  const [showMenu, setShowMenu] = useState(false)
  const [seeTable, setSeeTable] = useState(false) // round-over dialog tucked away to look at the final table
  const phase = game?.phase
  useEffect(() => { if (phase !== 'roundOver') setSeeTable(false) }, [phase])
    const [showLog, setShowLog] = useState(false)
  const [showDiscards, setShowDiscards] = useState(false)
  const [pickIdx, setPickIdx] = useState<number | null>(null) // discard picked in the Discards sheet
  const [sound, setSound] = useState(soundOn)
  const [speed, setSpeed] = useState<'slow' | 'normal' | 'fast'>(() => { try { const v = localStorage.getItem('rummy45:speed'); return v === 'slow' || v === 'fast' ? v : 'normal' } catch { return 'normal' } })
  const pace = { slow: 1.7, normal: 1, fast: 0.35 }[speed]

  useEffect(() => {
    if (online) return
    try {
      if (game) localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 1, game, rules, botCount, target, level, history, rack, cols: layoutCols, undo: undoStack } satisfies Saved))
      else localStorage.removeItem(SAVE_KEY)
    } catch { /* private mode or full: just don't save */ }
  }, [game, rules, botCount, target, level, history, rack, layoutCols, undoStack])
  const leaveGame = () => { botRun.current++; setConfirmNew(false); setUndoStack([]); if (online) online.newGame(); else setGame(null) }
  const [fresh, setFresh] = useState<{ ids: number[]; text: string; who: number; n: number } | null>(null)

  const start = (bots = botCount, ruleSet = rules) => {
    const names = [{ name: YOU, isBot: new URLSearchParams(location.search).has('auto') /* ?auto: watch bots play */ }, ...Array.from({ length: bots }, (_, i) => ({ name: `Bot ${i + 1}`, isBot: true }))]
    const seedParam = new URLSearchParams(location.search).get('seed') // ?seed=123 replays a deal
    setGame(newGame(names, seedParam ? +seedParam : Math.floor(Math.random() * 1e9), ruleSet))
    setSelected([]); setRack(emptyRack(cols, rows)); setLayoutCols(cols); setError(''); setUndoStack([]); setFresh(null); setHistory([])
  }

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
    if (online) { online.undo(); setSelected([]); setError(''); return }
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
  useEffect(() => { if (online?.error) setError(online.error) }, [online?.error, online?.errorCount])
  useEffect(() => { if (online) localStorage.setItem(rackKey(online.code), JSON.stringify({ rack, cols: layoutCols })) }, [rack, layoutCols]) // eslint-disable-line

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

  // A fanfare (and confetti) when you close; otherwise a short win or lose jingle.
  const iClosed = game?.phase === 'roundOver' && game.result?.closer === HUMAN
  useEffect(() => {
    if (game?.phase !== 'roundOver' || !game.result) return
    const pts = game.result.points
    sfx(game.result.closer === HUMAN ? 'close' : pts[HUMAN] >= Math.max(...pts) ? 'win' : 'lose')
  }, [game?.phase, game?.round]) // eslint-disable-line

  // A soft chime when it becomes your turn (not on the first render, and not when the round ends).
  const wasMyTurn = useRef<boolean | null>(null)
  useEffect(() => {
    const mine = !!game && game.current === HUMAN && game.phase !== 'roundOver'
    if (wasMyTurn.current === false && mine) sfx('turn')
    wasMyTurn.current = mine
  }, [game?.current, game?.phase, game?.round]) // eslint-disable-line

  // iOS keeps audio locked until a tap: the first touch anywhere unlocks it.
  useEffect(() => {
    const on = () => unlockAudio()
    addEventListener('pointerdown', on, { once: true, capture: true })
    return () => removeEventListener('pointerdown', on, { capture: true })
  }, [])

  // Record each finished round once.
  useEffect(() => {
    if (!online && game?.phase === 'roundOver' && game.result) {
      const round = game.round, pts = game.result.points
      setHistory((h) => (h.length >= round ? h : [...h, pts]))
    }
  }, [game?.phase, game?.round]) // eslint-disable-line

  if (!game || !me) {
    return (
      <div className={'setup' + (step === 'home' ? ' home' : '')}>
        {step === 'home' ? (
          <>
            <div className="setup-top"><LangPicker compact /><ThemePicker compact /></div>
            <h1>Rummy 45 <button className="help-btn" onClick={() => setShowRules(true)} aria-label={t('rulesBtn')}>?</button></h1>
            <p className="intro">{t('intro')}</p>
            <button className="primary deal-btn quick" onClick={() => { setBotCount(1); setLevel('normal'); setTarget(DEFAULT_TARGET); setRules(DEFAULT_RULES); start(1, DEFAULT_RULES) }}>
              <b>{t('home.quick')}</b><small>{t('home.quickSub')}</small>
            </button>
            <button className="mode-card" onClick={() => setStep('bots')}><b>🤖 {t('home.bots')}</b><span>{t('home.botsSub')}</span></button>
            {onPlayOnline && <button className="mode-card" onClick={onPlayOnline}><b>👥 {t('home.online')}</b><span>{t('home.onlineSub')}</span></button>}
          </>
        ) : (
          <>
            <button className="back-btn" onClick={() => setStep('home')}>‹ {t('back')}</button>
            <h1>{t('home.botsTitle')}</h1>
            <label>{t('opponents')}
              <select value={botCount} onChange={(e) => setBotCount(+e.target.value)}>
                <option value={1}>{t('bots.1')}</option><option value={2}>{t('bots.2')}</option><option value={3}>{t('bots.3')}</option>
              </select>
            </label>
            <div className="field"><span>{t('playTo')}</span><TargetPicker value={target} onChange={setTarget} /></div>
            <label>{t('botLevel')}
              <select value={level} onChange={(e) => setLevel(e.target.value as BotLevel)}>
                <option value="easy">{t('level.easy')}</option><option value="normal">{t('level.normal')}</option>
              </select>
            </label>
            <label>{t('botSpeed')}
              <select value={speed} onChange={(e) => { const v = e.target.value as 'slow' | 'normal' | 'fast'; setSpeed(v); try { localStorage.setItem('rummy45:speed', v) } catch { /* ignore */ } }}>
                <option value="slow">{t('speed.slow')}</option><option value="normal">{t('speed.normal')}</option><option value="fast">{t('speed.fast')}</option>
              </select>
            </label>
            <label>{t('openPoints')}
              <select value={rules.openingPoints} onChange={(e) => setRules({ ...rules, openingPoints: +e.target.value })}>
                <option value={45}>45</option><option value={50}>50</option>
              </select>
            </label>
            <label>{t('takeDiscard')}
              <select value={rules.takeDiscard} onChange={(e) => setRules({ ...rules, takeDiscard: e.target.value as RuleConfig['takeDiscard'] })}>
                <option value="meld">{t('take.meld')}</option>
                <option value="opened">{t('take.opened')}</option>
                <option value="always">{t('take.always')}</option>
              </select>
            </label>
            <label className="check"><input type="checkbox" checked={rules.handPenalty} onChange={(e) => setRules({ ...rules, handPenalty: e.target.checked })} /> {t('handPenalty')}</label>
            <button className="primary deal-btn" onClick={() => start()}>{t('deal')}</button>
          </>
        )}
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
  /** Table melds the given tiles could be added to right now (for the hint on the table). */
  const fitting = (ids: number[]) => new Set(ids.length && canAct && me.opened ? game.melds.filter((m) => applyMove(game, HUMAN, { type: 'add', meldId: m.id, tiles: ids }).ok).map((m) => m.id) : [])
  const fitIds = fitting(selected)
  const isFresh = (id: number) => !!fresh && fresh.ids.includes(id)
  // Groups on the rack: neighbouring tiles in a row. Valid ones can be melded straight from the rack.
  const info = groups.map((g) => {
    const ts = g.ids.map((id) => tileMap.get(id)!)
    const a = ts.length >= 3 ? arrangeTiles(ts) : null
    return { g, a, value: a ? openingValue(a) : 0 }
  })
  const validGroups = info.filter((i) => i.a)
  // What the Deschide / Coboară button would put down: every finished group the rules allow right now,
  // holding one back when you would be left with too few tiles.
  const ready = canAct ? pickGroups(validGroups.map((i) => ({ ids: i.g.ids, value: i.value, run: i.a!.kind === 'run' })), {
    handSize: me.hand.length,
    keep: me.opened && !game.turn.openedThisTurn ? 1 : 2,
    minValue: me.opened ? 0 : game.rules.openingPoints,
    needsRun: !me.opened && game.rules.openingNeedsRun,
    mustUse: owedDiscard ? game.turn.tookDiscard : null,
  }) : []
  const openTotal = ready.reduce((n, g) => n + g.value, 0)
  const canOpen = !me.opened && ready.length > 0

  // Finished groups stand on a green ledge with their points.
  const rackMelds = validGroups.map((i) => ({ ...i.g, value: i.value }))

  const meldMoves = (melds: number[][]): Move[] => (me.opened ? melds.map((tiles) => ({ type: 'meld', tiles })) : [{ type: 'open', melds }])
  /** Try moves one after the other: the state after all of them, or why one is refused. */
  const tryAll = (moves: Move[]): { state: GameState } | { error: string } => {
    let s = game
    for (const m of moves) {
      const r = applyMove(s, HUMAN, m)
      if (!r.ok) return { error: r.error }
      s = r.state
    }
    return { state: s }
  }
  /** Play several moves as one step: all of them or none, with a single Undo offline. */
  const playAll = (moves: Move[]) => {
    if (moves.length === 1) { play(moves[0]); return }
    const r = tryAll(moves)
    if ('error' in r) { setError(r.error); return }
    setSelected([]); setError('')
    if (online) { for (const m of moves) online.send(m); return }
    setUndoStack((u) => [...u, game]); flash(game, r.state, HUMAN); setGame(r.state)
  }
  /** The melds in a set of dragged tiles: one meld, or several whole green groups. Null if any tile is left over. */
  const meldsIn = (ids: number[]): number[][] | null => {
    if (arrangeTiles(ids.map((id) => tileMap.get(id)!))) return [ids]
    const whole = validGroups.map((i) => i.g.ids).filter((g) => g.every((id) => ids.includes(id)))
    return whole.length && whole.flat().length === ids.length ? whole : null
  }
  /** What dropping these tiles on a zone would do: the moves, or why not. */
  const planDrop = (target: string, ids: number[]): { moves: Move[] } | { error: string } => {
    if (!canAct) return { error: msg(myTurn ? 'ui.drawFirst' : 'ui.wait') }
    const attempt = (m: Move) => { const r = applyMove(game, HUMAN, m); return r.ok ? null : r.error }
    // One tile dropped on the table (anywhere that isn't a meld) is a discard; two or more open or meld.
    if (target === 'table' && ids.length === 1) {
      const m: Move = { type: 'discard', tile: ids[0] }
      const err = attempt(m)
      return err ? { error: err } : { moves: [m] }
    }
    if (target.startsWith('meld:')) {
      const meldId = +target.slice(5)
      const meld = game.melds.find((m) => m.id === meldId)
      if (!meld) return { error: msg('ui.noMeld') }
      const add: Move = { type: 'add', meldId, tiles: ids }
      const err = attempt(add)
      if (!err) return { moves: [add] }
      if (ids.length === 1 && meld.slots.some((sl) => isJoker(sl.tile))) {
        const swap: Move = { type: 'swapJoker', meldId, tile: ids[0] }
        if (!attempt(swap)) return { moves: [swap] }
      }
      return { error: err }
    }
    // Several tiles on the table: open with, or meld, exactly those tiles and nothing else.
    const melds = meldsIn(ids)
    if (!melds) return { error: msg('err.notValid') }
    const moves = meldMoves(melds)
    const r = tryAll(moves)
    return 'error' in r ? r : { moves }
  }
  const dropOut = (target: string, ids: number[]) => {
    const plan = planDrop(target, ids)
    if ('error' in plan) { setError(plan.error); buzz(30); return }
    playAll(plan.moves)
    buzz(14)
  }
  const dropState = (zone: string) => {
    if (!dragView || dragView.pile) return ''
    if (dragView.target !== zone) return ' drop-cand'
    const plan = planDrop(zone, dragView.ids)
    if ('error' in plan) return ' drop-cand drop-bad'
    // A discard ends your turn for good, so it must not look like a meld.
    return plan.moves[0].type === 'discard' ? ' drop-cand drop-discard' : ' drop-cand drop-ok'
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

  const toggle = (id: number) => { sfx('tick'); setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])) }
  const meldReady = () => playAll(meldMoves(ready.map((g) => g.ids)))
  const discard = () => {
    if (selected.length !== 1) return setError(msg('ui.clickOne'))
    play({ type: 'discard', tile: selected[0] })
  }
  const add = (meldId: number) => {
    if (!selected.length) return setError(msg('ui.clickTiles'))
    play({ type: 'add', meldId, tiles: selected })
  }
  const swap = (meldId: number) => play({ type: 'swapJoker', meldId, tile: selected[0] })

  const status = game.phase === 'roundOver' ? t('st.over')
    : !myTurn ? ''
    : canDraw ? (canTakeDiscard && game.rules.takeDiscard === 'meld' ? t(me.opened ? 'st.drawOpenedTake' : 'st.drawTakeLast') : t('st.draw'))
    : owedDiscard ? t('st.owed')
    : me.opened ? t('st.meldAdd')
    : canOpen ? t('st.canOpen')
    : t('st.arrange')

  return (
    <div className="table">
      <header>
        <strong>{t('round', { n: game.round })}</strong>
        <span className="trump">{t('trump')} <TileView tile={game.trump} small /></span>
        {target > 0 && <span className="muted target">{t('toTarget', { n: target })}</span>}
        {game.double && <span className="badge">{t('double')}</span>}
        <button className="help-btn menu-btn" onClick={() => setShowMenu(true)} aria-label={t('menu')} title={t('menu')}>⋯</button>
      </header>
      {showMenu && (
        <div className="menu-backdrop" onClick={() => setShowMenu(false)}>
          <div className="menu" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => { setShowMenu(false); setShowLog(true) }}>≡ {t('scoresLog')}</button>
            <button onClick={() => { setShowMenu(false); setShowRules(true) }}>? {t('rulesBtn')}</button>
            {(!online || online.isHost) && <button onClick={() => { setShowMenu(false); if (game.phase === 'roundOver') leaveGame(); else setConfirmNew(true) }}>{online ? t('lobby') : t('newGame')}</button>}
          </div>
        </div>
      )}

      <section className="opponents">
        {game.players.map((p, i) => (
          <div key={i} className={'opp' + (i === HUMAN ? ' me' : '') + (game.current === i && game.phase !== 'roundOver' ? ' active' : '')}>
            <div><strong>{tr(p.name)}</strong>{game.current === i && game.phase !== 'roundOver' && <span className="turn-tag">{i === HUMAN ? t('yourTurn') : t('playing')}</span>} {online && i !== HUMAN && !p.isBot && !online.connected[i] && <span className="badge offline">{t('offline')}</span>} {p.opened && <span className="badge">{t('opened')}</span>}</div>
            {i !== HUMAN && <div className="backs">{p.hand.map((t) => <span key={t.id} className="back" />)}</div>}
            <div className="muted"><span className="tcount">{p.hand.length}</span><span className="tw">{t('tiles')}</span> · <b>{p.total}</b>{t('pts')}</div>
          </div>
        ))}
      </section>


      <div className="middle-wrap">
      <div className="toast-slot">{fresh && fresh.who !== HUMAN && <div key={fresh.n} className="toast">{tr(fresh.text)}</div>}</div>
      <section className={'middle' + dropState('table')} data-drop="table">
        <div className="piles" ref={pilesRef}>
          <button
            className={'pile stock' + (canDraw && game.stock.length > 0 ? ' can-draw' : '')}
            disabled={!canDraw || !game.stock.length}
            onPointerDown={(e) => pileDrag(e, 'stock', [], canDraw && game.stock.length > 0)}
            onClick={() => { if (!justDragged.current) play({ type: 'draw' }) }}
          >
            {t('stock')}<br /><b>{game.stock.length}</b>
          </button>
          <div className="pile discard-zone">
            <div className="muted">{game.discard.length > 0
              ? <button className="pile-all" onClick={() => { setPickIdx(null); setShowDiscards(true) }} title={t('discardsAll', { n: game.discard.length })}>{t('discard')} · {game.discard.length} ▾</button>
              : t('discard')}</div>
            {game.discard.length ? (
              <div className="fan">
                {game.discard.map((tile, i) => {
                  if (i < game.discard.length - STRIP) return null
                  const t = tile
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
            ) : null}
          </div>
        </div>
        <div className="melds">
          {game.players.map((pl, owner) => {
            const mine = game.melds.filter((m) => m.owner === owner)
            if (!mine.length) return null
            const total = mine.reduce((sum, m) => sum + openingValue(m), 0)
            return (
              <div key={owner} className={'meld-group' + (owner === HUMAN ? ' mine' : '')}>
                <div className="meld-owner">{owner === HUMAN ? t('you') : tr(pl.name)} · {t('ptsN', { n: total })}</div>
                <div className="meld-row">
                  {mine.map((m) => {
                    const hasJoker = m.slots.some((s) => isJoker(s.tile))
                    const canSwap = canAct && me.opened && selected.length === 1 && hasJoker && applyMove(game, HUMAN, { type: 'swapJoker', meldId: m.id, tile: selected[0] }).ok
                    const canAdd = fitIds.has(m.id)
                    return (
                      <div key={m.id} className={'meld' + (canAdd || canSwap ? ' can-add' : selected.length && canAct && me.opened ? ' no-fit' : '') + dropState(`meld:${m.id}`)} data-drop={`meld:${m.id}`} onClick={canAdd ? () => add(m.id) : canSwap ? () => swap(m.id) : undefined}>
                        <div className="meld-tiles">
                          {m.slots.map((s) => (
                            <TileView key={s.tile.id} tile={s.tile} small fresh={isFresh(s.tile.id)} standsFor={isJoker(s.tile) ? tr(msg('tile', { color: msg(`color.${s.color}`), num: s.num === 14 ? 1 : s.num })) : undefined} />
                          ))}
                        </div>
                        {canSwap && <button className="swap" onClick={(e) => { e.stopPropagation(); swap(m.id) }}>{t('swapJoker')}</button>}
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </section>
      {canOpen && <button className="primary open-btn" onClick={meldReady}>{t('open', { n: openTotal })}</button>}
      {me.opened && ready.length > 0 && <button className="primary open-btn" onClick={meldReady}>{t('meldDown', { n: ready.flatMap((g) => g.ids).length })}</button>}
      {/* Landscape has no status row: refusals and Undo float over the table instead. */}
      {error.text && <div key={error.n} className="err-float" role="alert">{tr(error.text)}</div>}
      {myTurn && (online ? online.canUndo : undoStack.length > 0) && <button className="undo-float" onClick={undo}>{t('undo')}</button>}
      </div>

      <section className={'mine' + (myTurn ? ' my-turn' : '')}>
        <div className={'rack-zone' + (dragView?.pile && dragView.target === 'rack' ? ' drop-ok' : dragView?.pile ? ' drop-cand' : '')}>
        <RackBoard
          rack={view}
          tiles={tileMap}
          selected={selected}
          melds={rackMelds}
          canSelect={canAct}
          highlightId={owedDiscard ? game.turn.tookDiscard : null}
          cols={cols}
          onChange={(r) => { sfx('place'); setRack(r) }}
          onToggle={toggle}
          onDrag={driveDrag}
          onDropOut={dropOut}
        />
        </div>
      </section>

      {/* Always mounted (hidden when idle) so its compositor layer exists before the first touch. */}
      <div className={'drag-ghost' + (dragView?.touch ? ' touch' : '')} style={{ transform: ghostTransform(ghostPos.x, ghostPos.y), visibility: dragView ? 'visible' : 'hidden', '--gw': (dragView?.w ?? 0) + 'px', '--gh': (dragView?.h ?? 0) + 'px' } as React.CSSProperties}>
        {dragView && <>
          {dragView.pile === 'stock' ? <span className="ghost-back" /> : dragView.ids.slice(0, 4).map((id) => {
            const t = tileMap.get(id) ?? game.discard.find((d) => d.id === id)
            return t ? <TileView key={id} tile={t} onClick={() => {}} /> : null
          })}
          {dragView.ids.length > 1 && <span className="ghost-count">{dragView.ids.length}</span>}
        </>}
      </div>

      {showRules && <RulesDialog rules={game.rules} onClose={() => setShowRules(false)} />}

      {showDiscards && <DiscardsSheet game={game} me={me} canTakeAt={canTakeAt} canDraw={canDraw} pickIdx={pickIdx} setPickIdx={setPickIdx} onClose={() => setShowDiscards(false)} onTake={(i) => { setShowDiscards(false); play({ type: 'takeDiscard', index: i }) }} />}

      {showLog && (
        <div className="overlay" onClick={() => setShowLog(false)}>
          <div className="dialog logdlg" onClick={(e) => e.stopPropagation()}>
            <h2>{t('scores')}</h2>
            <table className="board" ref={(el) => { if (el) el.scrollLeft = el.scrollWidth }}>
              <thead><tr><th />{history.map((_, r) => <th key={r} className="r">R{r + 1}</th>)}<th className="r">{t('total')}</th></tr></thead>
              <tbody>
                {game.players.map((p, i) => (
                  <tr key={i}><td><strong>{tr(p.name)}</strong></td>{history.map((pts, r) => <td key={r} className="r">{pts[i]}</td>)}<td className="r"><b>{p.total}</b></td></tr>
                ))}
              </tbody>
            </table>
            <h3>{t('movesThisRound')}</h3>
            <div className="logfull">{[...game.log].reverse().map((l, i) => <div key={i}>{tr(l)}</div>)}</div>
            <LangPicker />
            <div className="dialog-actions">
              <button onClick={() => { const v = !sound; setSound(v); setSoundOn(v); if (v) sfx('turn') }}>{sound ? t('soundOn') : t('soundOff')}</button>
              <button className="primary" onClick={() => setShowLog(false)}>{t('close')}</button>
            </div>
          </div>
        </div>
      )}

      {confirmNew && (
        <div className="overlay" onClick={() => setConfirmNew(false)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h2>{online ? t('endTitle') : t('leaveTitle')}</h2>
            <div className="muted">{online ? t('endText') : t('leaveText')}</div>
            <div className="dialog-actions">
              <button onClick={() => setConfirmNew(false)}>{t('keepPlaying')}</button>
              <button className="primary" onClick={leaveGame}>{online ? t('backToLobby') : t('newGame')}</button>
            </div>
          </div>
        </div>
      )}

      {game.phase === 'roundOver' && game.result && seeTable && <button className="primary open-btn result-btn" onClick={() => setSeeTable(false)}>{t('showResult')}</button>}
      {game.phase === 'roundOver' && game.result && !seeTable && (() => {
        const totals = game.players.map((p) => p.total)
        const top = Math.max(...totals)
        const leaders = totals.filter((t) => t === top).length
        const over = (target === 0 || (target > 0 && top >= target)) && leaders === 1
        const ranking = game.players.map((p, i) => ({ p, i })).sort((a, b) => b.p.total - a.p.total)
        const rows = history.length ? history : [game.result.points]
        return (
          <div className="overlay">
            <div className="dialog">
              {((over && ranking[0].i === HUMAN) || iClosed) && <Confetti />}
              <h2>
                {over ? (ranking[0].i === HUMAN ? t('winYou') : t('winOther', { name: ranking[0].p.name }))
                  : game.result.closer === null ? t('roundOver') : game.result.closer === HUMAN ? t('closedYou') : t('closed', { name: game.players[game.result.closer].name })}
              </h2>
              {!over && target > 0 && <div className="muted">{t('firstTo', { n: target })} {leaders > 1 && top >= target ? t('tied') : ''}</div>}
              <table className="board" ref={(el) => { if (el) el.scrollLeft = el.scrollWidth }}>
                <thead>
                  <tr><th />{rows.length > 1 && rows.map((_, r) => <th key={r} className="r">R{r + 1}</th>)}<th className="r">{t('total')}</th></tr>
                </thead>
                <tbody>
                  {ranking.map(({ p, i }, place) => (
                    <tr key={i} className={over && place === 0 ? 'winner' : undefined}>
                      <td><strong>{over && place === 0 ? '🏆 ' : ''}{tr(p.name)}</strong></td>
                      {rows.length > 1 && rows.map((pts, r) => <td key={r} className={'r' + (r === rows.length - 1 ? ' now' : '')}>{pts[i]}</td>)}
                      <td className="r"><b>{p.total}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="lines-chips">
                {game.players.map((p, i) => (
                  <div key={i} className="chip-row"><b>{tr(p.name)}</b>{(game.result!.lines[i].length ? game.result!.lines[i] : [t('noPoints')]).map((l, k) => <span key={k} className="chip">{tr(l)}</span>)}</div>
                ))}
              </div>
              <div className="dialog-actions"><button onClick={() => setSeeTable(true)}>{t('viewTable')}</button>{over
                ? (!online || online.isHost) && <button className="primary" onClick={leaveGame}>{online ? t('backToLobby') : t('newGame')}</button>
                : online
                  ? online.isHost ? <button className="primary" onClick={() => { setSelected([]); online.nextRound() }}>{t('nextRound')}</button> : <div className="muted">{t('waitNext')}</div>
                  : <button className="primary" onClick={() => { setSelected([]); setUndoStack([]); setGame(deal(game)) }}>{t('nextRound')}</button>}</div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}
