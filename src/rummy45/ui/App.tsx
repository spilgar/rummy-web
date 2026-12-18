import { useEffect, useMemo, useRef, useState } from 'react'
import { DEFAULT_RULES, type GameState, type Move, type RuleConfig, applyMove, deal, newGame } from '../engine/game'
import { arrangeTiles, openingValue } from '../engine/melds'
import { planTurn } from '../engine/bot'
import { isJoker } from '../engine/tiles'
import { TileView } from './TileView'
import { RackBoard } from './Rack'
import { COLS, type Rack, autoSort, emptyRack, groupsOf, syncRack } from './rackLogic'

const HUMAN = 0
export function App() {
  const cols = COLS // 12 slots per row on every screen; tile size scales with the width
  const [rules, setRules] = useState<RuleConfig>(DEFAULT_RULES)
  const [botCount, setBotCount] = useState(1)
  const [game, setGame] = useState<GameState | null>(null)
  const [rack, setRack] = useState<Rack>(() => emptyRack(cols)) // where the player has put each tile
  const [selected, setSelected] = useState<number[]>([])
  const [error, setError] = useState('')
  const botRun = useRef(0)

  const start = () => {
    const names = [{ name: 'You', isBot: false }, ...Array.from({ length: botCount }, (_, i) => ({ name: `Bot ${i + 1}`, isBot: true }))]
    const seedParam = new URLSearchParams(location.search).get('seed') // ?seed=123 replays a deal
    setGame(newGame(names, seedParam ? +seedParam : Math.floor(Math.random() * 1e9), rules))
    setSelected([]); setRack(emptyRack()); setError('')
  }

  // The rack always matches the hand: new tiles land after the last one, tiles you placed stay put.
  const me = game?.players[HUMAN]
  const tileMap = useMemo(() => new Map((me?.hand ?? []).map((t) => [t.id, t])), [me])
  const view = useMemo(() => syncRack(rack, (me?.hand ?? []).map((t) => t.id)), [rack, me])
  const groups = useMemo(() => groupsOf(view, cols), [view, cols])

  const play = (move: Move, player = HUMAN): boolean => {
    if (!game) return false
    const r = applyMove(game, player, move)
    if (!r.ok) { setError(r.error); return false }
    setError('')
    setGame(r.state)
    setSelected([])
    return true
  }

  // Bots take their turns one move at a time so you can follow along.
  useEffect(() => {
    if (!game || game.phase === 'roundOver') return
    const cur = game.players[game.current]
    if (!cur.isBot) return
    const token = ++botRun.current
    const moves = planTurn(game, game.current)
    let s = game
    const player = game.current
    let i = 0
    const step = () => {
      if (token !== botRun.current) return
      if (i >= moves.length) return
      const r = applyMove(s, player, moves[i++])
      if (!r.ok) { console.error('bot move failed', r.error); return }
      s = r.state
      setGame(s)
      setTimeout(step, 650)
    }
    const t = setTimeout(step, 700)
    return () => clearTimeout(t)
  }, [game?.current, game?.round, game?.phase === 'roundOver']) // eslint-disable-line

  if (!game || !me) {
    return (
      <div className="setup">
        <h1>Rummy 45</h1>
        <p>Romanian tile rummy. Open with 45 points and a run, then meld, extend, swap jokers and close.</p>
        <label>Opponents
          <select value={botCount} onChange={(e) => setBotCount(+e.target.value)}>
            <option value={1}>1 bot</option><option value={2}>2 bots</option><option value={3}>3 bots</option>
          </select>
        </label>
        <label>Points to open
          <select value={rules.openingPoints} onChange={(e) => setRules({ ...rules, openingPoints: +e.target.value })}>
            <option value={45}>45</option><option value={50}>50</option>
          </select>
        </label>
        <label>Taking from the discard
          <select value={rules.takeDiscard} onChange={(e) => setRules({ ...rules, takeDiscard: e.target.value as RuleConfig['takeDiscard'] })}>
            <option value="opened">Only after you have opened</option><option value="always">Anytime</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={rules.handPenalty} onChange={(e) => setRules({ ...rules, handPenalty: e.target.checked })} /> Subtract tiles left in hand</label>
        <button className="primary" onClick={start}>Deal</button>
      </div>
    )
  }

  const myTurn = game.current === HUMAN && game.phase !== 'roundOver'
  const canDraw = myTurn && game.phase === 'draw'
  const canAct = myTurn && game.phase === 'play'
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
    let s = game
    for (const i of validGroups) {
      const r = applyMove(s, HUMAN, { type: 'meld', tiles: i.g.ids })
      if (!r.ok) { setError(r.error); break }
      s = r.state
    }
    if (s !== game) { setGame(s); setSelected([]); if (s.log.length > game.log.length) setError('') }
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
    : canDraw ? 'Your turn: draw or take the discard.'
    : me.opened ? 'Meld, add, then discard.'
    : `Open: ${game.rules.openingPoints} points${game.rules.openingNeedsRun ? ' and a run' : ''}.`

  return (
    <div className="table">
      <header>
        <strong>Round {game.round}</strong>
        <span className="trump">Trump: <TileView tile={game.trump} small /></span>
        {game.double && <span className="badge">Double round</span>}
        <button onClick={() => { botRun.current++; setGame(null) }}>New game</button>
      </header>

      <section className="opponents">
        {game.players.map((p, i) => i === HUMAN ? null : (
          <div key={i} className={'opp' + (game.current === i && game.phase !== 'roundOver' ? ' active' : '')}>
            <div><strong>{p.name}</strong> {p.opened && <span className="badge">opened</span>}</div>
            <div className="backs">{p.hand.map((t) => <span key={t.id} className="back" />)}</div>
            <div className="muted">{p.hand.length} tiles · {p.total} pts</div>
          </div>
        ))}
      </section>

      <section className="middle">
        <div className="piles">
          <button className="pile stock" disabled={!canDraw || !game.stock.length} onClick={() => play({ type: 'draw' })}>
            Stock<br /><b>{game.stock.length}</b>
          </button>
          <div className="pile">
            <div className="muted">Discard</div>
            {game.discard.length ? (
              <TileView
                tile={game.discard.at(-1)!}
                onClick={canDraw && (me.opened || game.rules.takeDiscard === 'always') ? () => play({ type: 'takeDiscard' }) : undefined}
              />
            ) : <div className="empty">empty</div>}
          </div>
        </div>
        <div className="melds">
          {game.melds.length === 0 && <div className="muted">No melds on the table yet.</div>}
          {game.melds.map((m) => {
            const hasJoker = m.slots.some((s) => isJoker(s.tile))
            const canSwap = canAct && me.opened && selected.length === 1 && hasJoker
            return (
              <div key={m.id} className="meld">
                <div className="meld-tiles">
                  {m.slots.map((s) => (
                    <TileView key={s.tile.id} tile={s.tile} small standsFor={isJoker(s.tile) ? `${s.color} ${s.num === 14 ? 1 : s.num}` : undefined} />
                  ))}
                </div>
                <div className="meld-actions">
                  <span className="muted">{game.players[m.owner].name}</span>
                  <button disabled={!canAct || !me.opened || !selected.length} onClick={() => add(m.id)}>Add</button>
                  {hasJoker && <button disabled={!canSwap} onClick={() => swap(m.id)}>Swap joker</button>}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <section className="mine">
        <div className="status">
          <span className={'status-text' + (error ? ' error' : '')}>{error || status}</span>
          <span className="sorts">
            <button onClick={() => setRack(autoSort(me.hand, 'runs', cols))} title="Group by colour, in number order">Colour</button>
            <button onClick={() => setRack(autoSort(me.hand, 'sets', cols))} title="Group by number">Number</button>
          </span>
        </div>
        <RackBoard
          rack={view}
          tiles={tileMap}
          selected={selected}
          validIds={validIds}
          canSelect={canAct}
          cols={cols}
          onChange={setRack}
          onToggle={toggle}
        />
        <div className="actions">
          <span className="muted hint">Drag tiles to arrange. A green edge means a valid run or set. Click a tile to select it.</span>
          <span className="spacer" />
          {canAct && !me.opened && (
            <>
              <span className={'counter' + (canOpen ? ' ok' : '')}>
                {openTotal} / {game.rules.openingPoints}
              </span>
              <button className="primary" disabled={!canOpen} onClick={open}>Open</button>
            </>
          )}
          {canAct && me.opened && validGroups.length > 0 && (
            <button className="primary" onClick={meldAll}>Meld{validGroups.length > 1 ? ` ${validGroups.length}` : ''}</button>
          )}
          <button className="primary" disabled={!canAct || selected.length !== 1} onClick={discard}>Discard</button>
        </div>
        <div className="log">{game.log.slice(-4).map((l, i) => <div key={i}>{l}</div>)}</div>
      </section>

      {game.phase === 'roundOver' && game.result && (
        <div className="overlay">
          <div className="dialog">
            <h2>{game.result.closer === null ? 'Round over' : `${game.players[game.result.closer].name} closed the round`}</h2>
            <table>
              <tbody>
                {game.players.map((p, i) => (
                  <tr key={i}>
                    <td><strong>{p.name}</strong><div className="muted">{game.result!.lines[i].join(' · ') || 'No points'}</div></td>
                    <td className="r">{game.result!.points[i] >= 0 ? '+' : ''}{game.result!.points[i]}</td>
                    <td className="r"><b>{p.total}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="primary" onClick={() => { setSelected([]); setGame(deal(game)) }}>Next round</button>
          </div>
        </div>
      )}
    </div>
  )
}
