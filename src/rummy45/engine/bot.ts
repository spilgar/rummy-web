// A simple greedy bot. It searches its hand for the best set of melds,
// opens as soon as it can, adds what it can, and throws away its loneliest tile.

import { type Color, COLORS, type Tile, faceValue, isJoker } from './tiles'
import { type MeldKind, arrange, matchesSlot, openingSlotValue, pinned } from './melds'
import { type GameState, type Move, applyMove } from './game'

interface Candidate {
  kind: MeldKind
  /** Real tiles needed, as "color:num" keys (num 1 for aces, high or low). */
  keys: string[]
  jokers: number
  value: number
}

const key = (c: Color, n: number) => `${c}:${n}`

/** Every run and set this hand could form, using at most 2 jokers and at least 2 real tiles. */
function candidates(hand: Tile[]): Candidate[] {
  const counts = new Map<string, number>()
  let J = 0
  for (const t of hand) {
    if (isJoker(t)) J++
    else counts.set(key(t.color!, t.num!), (counts.get(key(t.color!, t.num!)) ?? 0) + 1)
  }
  const maxJ = Math.min(J, 2)
  const out: Candidate[] = []

  for (const color of COLORS) {
    for (let lo = 1; lo <= 12; lo++) {
      for (let hi = lo + 2; hi <= 14; hi++) {
        if (lo === 1 && hi === 14) break
        const keys: string[] = []
        let missing = 0
        let value = 0
        for (let pos = lo; pos <= hi; pos++) {
          const k = key(color, pos === 14 ? 1 : pos)
          if (counts.get(k)) keys.push(k)
          else missing++
          value += openingSlotValue('run', { tile: null as never, color, num: pos })
        }
        if (missing > maxJ) break
        if (keys.length >= 2) out.push({ kind: 'run', keys, jokers: missing, value })
      }
    }
  }

  for (let n = 1; n <= 13; n++) {
    const present = COLORS.filter((c) => counts.get(key(c, n)))
    const subsets = (1 << present.length) - 1
    for (let mask = 1; mask <= subsets; mask++) {
      const keys = present.filter((_, i) => mask & (1 << i)).map((c) => key(c, n))
      if (keys.length < 2) continue
      for (let j = 0; j <= maxJ; j++) {
        const size = keys.length + j
        if (size < 3 || size > 4) continue
        out.push({ kind: 'set', keys, jokers: j, value: size * openingSlotValue('set', { tile: null as never, color: 'red', num: n }) })
      }
    }
  }
  // Prefer fewer jokers for the same value, then bigger value first.
  return out.sort((a, b) => b.value - a.value || a.jokers - b.jokers)
}

/**
 * Pick disjoint melds from the hand maximising opening value, using at most maxTiles tiles.
 * Returns tile ids per meld.
 */
export function bestMelds(hand: Tile[], maxTiles: number, needRun: boolean): { melds: number[][]; value: number } {
  const cands = candidates(hand)
  const counts = new Map<string, number>()
  let jokers = 0
  for (const t of hand) {
    if (isJoker(t)) jokers++
    else counts.set(key(t.color!, t.num!), (counts.get(key(t.color!, t.num!)) ?? 0) + 1)
  }

  let best: { picks: Candidate[]; value: number } = { picks: [], value: 0 }
  let nodes = 0
  const picks: Candidate[] = []
  const dfs = (from: number, value: number, used: number, hasRun: boolean) => {
    if (++nodes > 30000) return
    if ((!needRun || hasRun) && value > best.value) best = { picks: picks.slice(), value }
    for (let i = from; i < cands.length; i++) {
      const c = cands[i]
      const size = c.keys.length + c.jokers
      if (used + size > maxTiles || c.jokers > jokers) continue
      if (!c.keys.every((k) => (counts.get(k) ?? 0) > 0)) continue
      for (const k of c.keys) counts.set(k, counts.get(k)! - 1)
      jokers -= c.jokers
      picks.push(c)
      dfs(i, value + c.value, used + size, hasRun || c.kind === 'run')
      picks.pop()
      jokers += c.jokers
      for (const k of c.keys) counts.set(k, counts.get(k)! + 1)
    }
  }
  dfs(0, 0, 0, false)

  // Map keys back to concrete tile ids.
  const pool = hand.slice()
  const takeKey = (k: string) => {
    const i = pool.findIndex((t) => !isJoker(t) && key(t.color!, t.num!) === k)
    return pool.splice(i, 1)[0].id
  }
  const takeJoker = () => pool.splice(pool.findIndex(isJoker), 1)[0].id
  const melds = best.picks.map((c) => [...c.keys.map(takeKey), ...Array.from({ length: c.jokers }, takeJoker)])
  return { melds, value: best.value }
}

/** How connected a tile is to the rest of the hand: higher means more worth keeping. */
function keepScore(t: Tile, hand: Tile[]): number {
  if (isJoker(t)) return 1000
  let score = 0
  for (const o of hand) {
    if (o.id === t.id || isJoker(o)) continue
    if (o.color === t.color) {
      const d = Math.abs(o.num! - t.num!)
      if (d === 1) score += 3
      else if (d === 2) score += 2
      else if (d === 0) score -= 1 // a duplicate is only useful as a spare
    } else if (o.num === t.num) score += 3
  }
  return score * 100 - faceValue(t) // ties: drop the most expensive tile
}

/** Plan a whole turn for player p. Every move is checked against the engine before it is kept. */
export function planTurn(state: GameState, p: number): Move[] {
  const moves: Move[] = []
  let s = state
  const tryMove = (m: Move) => {
    const r = applyMove(s, p, m)
    if (r.ok) { s = r.state; moves.push(m) }
    return r.ok
  }
  const me = () => s.players[p]

  // 1. Draw: take the discard only if it lets us meld more tiles right now.
  if (s.phase === 'draw') {
    const top = s.discard.at(-1)
    let took = false
    if (top && (me().opened || s.rules.takeDiscard === 'always')) {
      const before = bestMelds(me().hand, me().hand.length, false)
      const after = bestMelds([...me().hand, top], me().hand.length, false)
      const fitsTable = !isJoker(top) && s.melds.some((m) => arrange([...pinned(m.slots), { tile: top }], m.kind))
      const useful = isJoker(top) || after.melds.flat().includes(top.id) && after.value > before.value || (me().opened && fitsTable)
      if (useful) took = tryMove({ type: 'takeDiscard' })
    }
    if (!took && !tryMove({ type: 'draw' })) return moves
  }

  // 2. Open if we can.
  if (!me().opened) {
    const { melds, value } = bestMelds(me().hand, me().hand.length - 2, s.rules.openingNeedsRun)
    if (value >= s.rules.openingPoints && melds.length) tryMove({ type: 'open', melds })
  }

  if (me().opened) {
    // 3. Swap jokers out of the table when we hold the real tile.
    for (const m of s.melds)
      for (const sl of m.slots) {
        if (!isJoker(sl.tile)) continue
        const real = me().hand.find((t) => matchesSlot(t, sl))
        if (real) tryMove({ type: 'swapJoker', meldId: m.id, tile: real.id })
      }
    // 4. New melds from hand.
    if (!s.turn.openedThisTurn) {
      const { melds } = bestMelds(me().hand, me().hand.length - 1, false)
      for (const ids of melds) tryMove({ type: 'meld', tiles: ids })
    }
    // 5. Add single tiles to melds on the table, jokers last.
    let added = true
    while (added) {
      added = false
      const hand = me().hand.slice().sort((a, b) => Number(isJoker(a)) - Number(isJoker(b)))
      for (const t of hand) {
        if (me().hand.length <= 1) break
        if (isJoker(t) && me().hand.some((h) => !isJoker(h) && h.id !== t.id) && me().hand.length > 2) continue
        for (const m of s.melds) {
          if (tryMove({ type: 'add', meldId: m.id, tiles: [t.id] })) { added = true; break }
        }
      }
    }
  }

  // 6. Discard the least useful tile (never the one we just took if we can avoid it).
  const hand = me().hand
  const choices = hand.filter((t) => t.id !== s.turn.tookDiscard || hand.length === 1)
  const worst = choices.slice().sort((a, b) => keepScore(a, hand) - keepScore(b, hand))
  for (const t of worst) if (tryMove({ type: 'discard', tile: t.id })) break
  return moves
}
