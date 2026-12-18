import { useEffect, useMemo, useRef, useState } from 'react'
import { DEFAULT_RULES, type GameState, type Move, type RuleConfig, applyMove, deal, newGame } from '../engine/game'
import { arrangeTiles, openingValue } from '../engine/melds'
import { planTurn } from '../engine/bot'
import { type Tile, faceValue, isJoker, tileLabel } from '../engine/tiles'
import { TileView } from './TileView'

const HUMAN = 0
const COLOR_ORDER = ['red', 'yellow', 'blue', 'black']

function sortByRun(hand: Tile[]) {
  return hand.slice().sort((a, b) => {
    if (isJoker(a) !== isJoker(b)) return isJoker(a) ? 1 : -1
    return COLOR_ORDER.indexOf(a.color ?? '') - COLOR_ORDER.indexOf(b.color ?? '') || (a.num ?? 0) - (b.num ?? 0)
  })
}
function sortBySet(hand: Tile[]) {
  return hand.slice().sort((a, b) => {
    if (isJoker(a) !== isJoker(b)) return isJoker(a) ? 1 : -1
    return (a.num ?? 0) - (b.num ?? 0) || COLOR_ORDER.indexOf(a.color ?? '') - COLOR_ORDER.indexOf(b.color ?? '')
  })
}

export function App() {
  const [rules, setRules] = useState<RuleConfig>(DEFAULT_RULES)
  const [botCount, setBotCount] = useState(1)
  const [game, setGame] = useState<GameState | null>(null)
  const [order, setOrder] = useState<number[]>([]) // hand display order (tile ids)
  const [selected, setSelected] = useState<number[]>([])
  const [staged, setStaged] = useState<number[][]>([]) // melds prepared for the opening
  const [error, setError] = useState('')
  const botRun = useRef(0)

  const start = () => {
    const names = [{ name: 'You', isBot: false }, ...Array.from({ length: botCount }, (_, i) => ({ name: `Bot ${i + 1}`, isBot: true }))]
    const seedParam = new URLSearchParams(location.search).get('seed') // ?seed=123 replays a deal
    setGame(newGame(names, seedParam ? +seedParam : Math.floor(Math.random() * 1e9), rules))
    setSelected([]); setStaged([]); setError('')
  }

  // Keep the hand's visual order stable across moves; new tiles go to the right.
  const me = game?.players[HUMAN]
  const hand = useMemo(() => {
    if (!me) return []
    const known = order.filter((id) => me.hand.some((t) => t.id === id))
    const fresh = me.hand.filter((t) => !known.includes(t.id)).map((t) => t.id)
    const ids = [...known, ...fresh]
    return ids.map((id) => me.hand.find((t) => t.id === id)!)
  }, [me, order])
  useEffect(() => { if (hand.length) setOrder(hand.map((t) => t.id)) }, [hand.map((t) => t.id).join(',')]) // eslint-disable-line

  const play = (move: Move, player = HUMAN): boolean => {
    if (!game) return false
    const r = applyMove(game, player, move)
    if (!r.ok) { setError(r.error); return false }
    setError('')
    setGame(r.state)
    setSelected([]); setStaged([])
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
  const selTiles = selected.map((id) => hand.find((t) => t.id === id)!).filter(Boolean)
  const preview = selTiles.length >= 3 ? arrangeTiles(selTiles) : null
  const stagedTotal = staged.reduce((sum, ids) => {
    const a = arrangeTiles(ids.map((id) => hand.find((t) => t.id === id)!))
    return sum + (a ? openingValue(a) : 0)
  }, 0)
  const previewValue = preview ? openingValue(preview) : 0
  const stagedIds = new Set(staged.flat())

  const toggle = (id: number) => {
    if (!canAct || stagedIds.has(id)) return
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  }

  const stage = () => {
    if (!preview) return setError('Select 3 or more tiles that form a valid run or set.')
    setStaged([...staged, selected]); setSelected([]); setError('')
  }
  const open = () => {
    const melds = preview ? [...staged, selected] : staged
    play({ type: 'open', melds })
  }
  const discard = () => {
    if (selected.length !== 1) return setError('Select exactly one tile to discard.')
    play({ type: 'discard', tile: selected[0] })
  }
  const add = (meldId: number) => {
    if (!selected.length) return setError('Select tile(s) in your hand first.')
    play({ type: 'add', meldId, tiles: selected })
  }
  const swap = (meldId: number) => play({ type: 'swapJoker', meldId, tile: selected[0] })

  const total = (stagedTotal + previewValue)
  const status = game.phase === 'roundOver' ? 'Round over'
    : !myTurn ? `${game.players[game.current].name} is playing…`
    : canDraw ? 'Your turn: draw from the stock or take the discard.'
    : me.opened ? 'Meld, add to melds, then discard one tile.'
    : `Select tiles and stage melds. Opening needs ${game.rules.openingPoints} points${game.rules.openingNeedsRun ? ' and a run' : ''}.`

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
          <span>{status}</span>
          {error && <span className="error">{error}</span>}
        </div>
        {staged.length > 0 && (
          <div className="staged">
            {staged.map((ids, i) => (
              <div key={i} className="meld-tiles staged-meld">
                {ids.map((id) => <TileView key={id} tile={hand.find((t) => t.id === id)!} small />)}
                <button onClick={() => setStaged(staged.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
          </div>
        )}
        <div className="hand">
          {hand.map((t) => (
            <TileView key={t.id} tile={t} selected={selected.includes(t.id)} onClick={canAct && !stagedIds.has(t.id) ? () => toggle(t.id) : undefined}
              title={`${tileLabel(t)} (${faceValue(t)})`} />
          ))}
        </div>
        <div className="actions">
          <button onClick={() => setOrder(sortByRun(hand).map((t) => t.id))}>Sort 1-2-3</button>
          <button onClick={() => setOrder(sortBySet(hand).map((t) => t.id))}>Sort by number</button>
          <span className="spacer" />
          {canAct && !me.opened && (
            <>
              <span className={'counter' + (total >= game.rules.openingPoints ? ' ok' : '')}>
                {total} / {game.rules.openingPoints}
              </span>
              <button disabled={!preview} onClick={stage}>Stage meld</button>
              <button className="primary" disabled={total < game.rules.openingPoints} onClick={open}>Open</button>
            </>
          )}
          {canAct && me.opened && (
            <button disabled={!preview} onClick={() => play({ type: 'meld', tiles: selected })}>
              Meld{preview ? ` (${preview.kind})` : ''}
            </button>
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
            <button className="primary" onClick={() => { setSelected([]); setStaged([]); setGame(deal(game)) }}>Next round</button>
          </div>
        </div>
      )}
    </div>
  )
}
