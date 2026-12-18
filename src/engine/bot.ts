// A simple greedy bot. It searches its hand for the best set of melds,
// opens as soon as it can, adds what it can, and throws away its loneliest tile.

import { type Color, COLORS, type Tile, faceValue, isJoker } from './tiles'
import { type MeldKind, arrange, matchesSlot, openingSlotValue, pinned } from './melds'
import { type GameState, type Move, applyMove } from './game'

export type BotLevel = 'easy' | 'normal'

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

/** Copies (0-2) of a tile we can see and that nobody can still draw: discards, melds, our own hand. */
function seenCount(t: Tile, s: GameState, hand: Tile[]): number {
  let n = 0
  const same = (o: Tile) => !isJoker(o) && o.color === t.color && o.num === t.num
  for (const o of s.discard) if (same(o)) n++
  for (const m of s.melds) for (const sl of m.slots) if (same(sl.tile)) n++
  for (const o of hand) if (same(o)) n++
  return n
}

/**
 * How connected a tile is to the rest of the hand: higher means more worth keeping.
 * Normal bots also discount partners that are already dead (both copies seen elsewhere)
 * and value the trump twin, which is worth a bonus once melded.
 */
function keepScore(t: Tile, hand: Tile[], s: GameState, level: BotLevel): number {
  if (isJoker(t)) return 1000
  let score = 0
  for (const o of hand) {
    if (o.id === t.id || isJoker(o)) continue
    let w = 0
    if (o.color === t.color) {
      const d = Math.abs(o.num! - t.num!)
      if (d === 1) w = 3
      else if (d === 2) w = 2
      else if (d === 0) w = -1 // a duplicate is only useful as a spare
    } else if (o.num === t.num) w = 3
    if (w > 0 && level === 'normal') {
      // Neighbours that are still out there are what makes a pair promising.
      const need = o.color === t.color ? Math.min(o.num!, t.num!) : t.num!
      const dead = seenCount({ ...t, num: need } as Tile, s, hand) >= 2
      if (dead && o.color === t.color && Math.abs(o.num! - t.num!) === 2) w -= 1
    }
    score += w
  }
  if (level === 'normal' && !isJoker(s.trump) && t.color === s.trump.color && t.num === s.trump.num) score += 4
  return score * 100 - faceValue(t) // ties: drop the most expensive tile
}

/** Would giving this tile away help someone? True if it fits a meld on the table and its owner could add it. */
function feedsOpponent(t: Tile, s: GameState, p: number): boolean {
  if (isJoker(t)) return true
  if (!s.players.some((o, i) => i !== p && o.opened)) return false
  return s.melds.some((m) => !!arrange([...pinned(m.slots), { tile: t }], m.kind))
}

/** Plan a whole turn for player p. Every move is checked against the engine before it is kept. */
export function planTurn(state: GameState, p: number, level: BotLevel = 'normal'): Move[] {
  const first = state.phase === 'draw' ? shouldTake(state, p, level) : false
  if (first) {
    const taking = playOut(state, p, level, true)
    if (taking.done) return taking.moves
  }
  return playOut(state, p, level, false).moves
}

function canTake(s: GameState, p: number): boolean {
  const me = s.players[p]
  return !!s.discard.length && (s.rules.takeDiscard !== 'opened' || me.opened)
}

/** Is the top discard worth trying? Cheap check; playOut then proves the whole turn works. */
function shouldTake(s: GameState, p: number, level: BotLevel): boolean {
  if (level === 'easy' || !canTake(s, p)) return false
  const me = s.players[p]
  const top = s.discard.at(-1)!
  if (isJoker(top)) return true
  const before = bestMelds(me.hand, me.hand.length, false)
  const after = bestMelds([...me.hand, top], me.hand.length, false)
  if (after.melds.flat().includes(top.id) && after.value > before.value) return true
  return me.opened && s.melds.some((m) => !!arrange([...pinned(m.slots), { tile: top }], m.kind))
}

function playOut(state: GameState, p: number, level: BotLevel, takeDiscard: boolean): { moves: Move[]; done: boolean } {
  const moves: Move[] = []
  let s = state
  const tryMove = (m: Move) => {
    const r = applyMove(s, p, m)
    if (r.ok) { s = r.state; moves.push(m) }
    return r.ok
  }
  const me = () => s.players[p]
  const easy = level === 'easy'

  // 1. Draw.
  if (s.phase === 'draw') {
    if (takeDiscard) { if (!tryMove({ type: 'takeDiscard' })) return { moves, done: false } }
    else if (!tryMove({ type: 'draw' })) return { moves, done: false }
  }

  // 2. Open if we can. Easy bots only open with a comfortable margin.
  if (!me().opened) {
    const { melds, value } = bestMelds(me().hand, me().hand.length - 2, s.rules.openingNeedsRun)
    if (value >= s.rules.openingPoints + (easy ? 5 : 0) && melds.length) tryMove({ type: 'open', melds })
  }

  if (me().opened) {
    // 3. Swap jokers out of the table when we hold the real tile.
    if (!easy)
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
    // 5. Add single tiles to melds on the table, jokers last (and only to finish the game).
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

  // 6. Discard. Easy bots pick among their three loneliest tiles at random (seeded by the deal),
  //    normal bots take the loneliest and avoid feeding melds on the table.
  const hand = me().hand
  const ranked = hand.filter((t) => t.id !== s.turn.tookDiscard || hand.length === 1)
    .sort((a, b) => keepScore(a, hand, s, level) - keepScore(b, hand, s, level))
  let order = ranked
  if (easy) {
    const k = (s.seed + s.log.length + p) % Math.min(3, ranked.length || 1)
    order = [ranked[k], ...ranked.filter((_, i) => i !== k)].filter(Boolean)
  } else {
    order = [...ranked.filter((t) => !feedsOpponent(t, s, p)), ...ranked.filter((t) => feedsOpponent(t, s, p))]
  }
  for (const t of order) if (tryMove({ type: 'discard', tile: t.id })) return { moves, done: true }
  return { moves, done: false }
}
