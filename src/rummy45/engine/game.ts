// The game itself: state, moves and scoring. Pure functions only, so the same
// code can run in the browser, in tests, in a bot, or later on a server.

import { type Tile, faceValue, isJoker, makeTiles, shuffle, tileLabel } from './tiles'
import { type MeldKind, type Slot, arrange, arrangeTiles, matchesSlot, openingValue, pinned } from './melds'

/** House rules. Defaults follow the common Romanian online version. */
export interface RuleConfig {
  /** Minimum points for the first meld. */
  openingPoints: number
  /** The first meld must include at least one run. */
  openingNeedsRun: boolean
  /**
   * 'meld': before opening you may take only the last discard; after opening any discard except the
   *   very first of the pile (you also pick up every tile above it). Either way the tile you chose must be
   *   used in a meld (or added to one) this turn.
   * 'opened': only players who have opened may take it, with no strings attached.
   * 'always': anyone may take it, with no strings attached.
   */
  takeDiscard: 'meld' | 'opened' | 'always'
  /** Bonus for going out. */
  closeBonus: number
  /** Bonus for melding the twin of the face-up trump tile (atu). */
  trumpBonus: number
  /** If the trump is a 1 or a joker, the round's points are doubled. */
  doubleOnAceOrJokerTrump: boolean
  /** Subtract the value of tiles left in hand at the end of a round. */
  handPenalty: boolean
  /** Extra penalty for a player who never opened in the round. */
  notOpenedPenalty: number
}

export const DEFAULT_RULES: RuleConfig = {
  openingPoints: 45,
  openingNeedsRun: true,
  takeDiscard: 'meld',
  closeBonus: 50,
  trumpBonus: 50,
  doubleOnAceOrJokerTrump: true,
  handPenalty: true,
  notOpenedPenalty: 0,
}

export interface Player {
  name: string
  isBot: boolean
  hand: Tile[]
  opened: boolean
  /** Total across rounds. */
  total: number
}

export interface TableMeld {
  id: number
  kind: MeldKind
  slots: Slot[]
  owner: number
}

export interface RoundResult {
  closer: number | null
  /** Points this round, per player. */
  points: number[]
  lines: string[][]
}

export interface GameState {
  rules: RuleConfig
  players: Player[]
  stock: Tile[]
  discard: Tile[]
  trump: Tile
  double: boolean
  melds: TableMeld[]
  /** Who put each tile on the table (tile id -> player). */
  placedBy: Record<number, number>
  current: number
  dealer: number
  round: number
  phase: 'draw' | 'play' | 'roundOver'
  turn: { openedThisTurn: boolean; tookDiscard: number | null }
  nextMeldId: number
  seed: number
  log: string[]
  result: RoundResult | null
}

export type Move =
  | { type: 'draw' }
  /** index: position in the discard pile (0 = the first discarded). Defaults to the last one. */
  | { type: 'takeDiscard'; index?: number }
  | { type: 'open'; melds: number[][] }
  | { type: 'meld'; tiles: number[] }
  | { type: 'add'; meldId: number; tiles: number[] }
  | { type: 'swapJoker'; meldId: number; tile: number }
  | { type: 'discard'; tile: number }

export type MoveResult = { ok: true; state: GameState } | { ok: false; error: string }

export function newGame(names: { name: string; isBot: boolean }[], seed: number, rules = DEFAULT_RULES): GameState {
  const players = names.map((n) => ({ ...n, hand: [], opened: false, total: 0 }))
  return deal({ rules, players, dealer: names.length - 2, round: 0, seed } as unknown as GameState)
}

/** Start the next round: shuffle, turn up the trump, deal 15 to the first player and 14 to the rest. */
export function deal(prev: GameState): GameState {
  const n = prev.players.length
  const dealer = (prev.dealer + 1) % n
  const seed = prev.seed + 1
  const stock = shuffle(makeTiles(), seed)
  const trump = stock.pop()!
  const first = (dealer + 1) % n
  const players = prev.players.map((p, i) => ({
    ...p,
    hand: stock.splice(0, i === first ? 15 : 14),
    opened: false,
  }))
  const double = prev.rules.doubleOnAceOrJokerTrump && (isJoker(trump) || trump.num === 1)
  return {
    rules: prev.rules,
    players,
    stock,
    discard: [],
    trump,
    double,
    melds: [],
    placedBy: {},
    current: first,
    dealer,
    round: prev.round + 1,
    // The first player starts with 15 tiles and skips the draw.
    phase: 'play',
    turn: { openedThisTurn: false, tookDiscard: null },
    nextMeldId: 1,
    seed,
    log: [`Round ${prev.round + 1}. Trump is ${tileLabel(trump)}${double ? ' (double round)' : ''}. ${players[first].name} starts.`],
    result: null,
  }
}

const fail = (error: string): MoveResult => ({ ok: false, error })

function takeFromHand(hand: Tile[], ids: number[]): { tiles: Tile[]; rest: Tile[] } | null {
  if (new Set(ids).size !== ids.length) return null
  const tiles: Tile[] = []
  for (const id of ids) {
    const t = hand.find((h) => h.id === id)
    if (!t) return null
    tiles.push(t)
  }
  return { tiles, rest: hand.filter((h) => !ids.includes(h.id)) }
}

/** Tiles that must stay in hand after melding: one to discard, two on the opening turn (no closing then). */
const minKeep = (s: GameState) => (s.turn.openedThisTurn ? 2 : 1)

export function applyMove(state: GameState, player: number, move: Move): MoveResult {
  if (state.phase === 'roundOver') return fail('The round is over.')
  if (player !== state.current) return fail('Not your turn.')
  const s: GameState = structuredClone(state)
  const me = s.players[player]
  const say = (msg: string) => s.log.push(`${me.name} ${msg}`)

  switch (move.type) {
    case 'draw': {
      if (s.phase !== 'draw') return fail('You already drew this turn.')
      const t = s.stock.pop()
      if (!t) return fail('The stock is empty.')
      me.hand.push(t)
      s.phase = 'play'
      say('draws from the stock.')
      return { ok: true, state: s }
    }

    case 'takeDiscard': {
      if (s.phase !== 'draw') return fail('You already drew this turn.')
      if (s.rules.takeDiscard === 'opened' && !me.opened) return fail('You can take the discard only after you have opened.')
      if (!s.discard.length) return fail('The discard pile is empty.')
      const index = move.index ?? s.discard.length - 1
      if (!Number.isInteger(index) || index < 0 || index >= s.discard.length) return fail('No such discard.')
      const last = s.discard.length - 1
      if (s.rules.takeDiscard !== 'meld' && index !== last) return fail('You can only take the last discard.')
      if (s.rules.takeDiscard === 'meld') {
        if (!me.opened && index !== last) return fail('Before you open you can only take the last discard.')
        if (me.opened && index === 0 && last > 0) return fail("You can't take the first discard of the round.")
      }
      const taken = s.discard.splice(index)
      const t = taken[0]
      me.hand.push(...taken)
      s.phase = 'play'
      s.turn.tookDiscard = t.id
      say(taken.length > 1 ? `takes ${tileLabel(t)} and ${taken.length - 1} more from the discards.` : `takes ${tileLabel(t)} from the discards.`)
      return { ok: true, state: s }
    }

    case 'open': {
      if (s.phase !== 'play') return fail('Draw a tile first.')
      if (me.opened) return fail('You have already opened.')
      if (move.melds.length === 0) return fail('Add at least one meld.')
      const all = move.melds.flat()
      const taken = takeFromHand(me.hand, all)
      if (!taken) return fail('Those tiles are not all in your hand.')
      let total = 0
      let hasRun = false
      const made: TableMeld[] = []
      for (const ids of move.melds) {
        const a = arrangeTiles(ids.map((id) => taken.tiles.find((t) => t.id === id)!))
        if (!a) return fail('One of the melds is not a valid run or set.')
        total += openingValue(a)
        hasRun ||= a.kind === 'run'
        made.push({ id: s.nextMeldId++, kind: a.kind, slots: a.slots, owner: player })
      }
      if (total < s.rules.openingPoints) return fail(`Opening needs ${s.rules.openingPoints} points; this is ${total}.`)
      if (s.rules.openingNeedsRun && !hasRun) return fail('Opening needs at least one run.')
      if (taken.rest.length < 2) return fail('Keep at least 2 tiles: you cannot close on the turn you open.')
      me.hand = taken.rest
      me.opened = true
      s.turn.openedThisTurn = true
      s.melds.push(...made)
      for (const id of all) s.placedBy[id] = player
      say(`opens with ${total} points.`)
      return { ok: true, state: s }
    }

    case 'meld': {
      if (s.phase !== 'play') return fail('Draw a tile first.')
      if (!me.opened) return fail('Open first (at least ' + s.rules.openingPoints + ' points).')
      const taken = takeFromHand(me.hand, move.tiles)
      if (!taken) return fail('Those tiles are not all in your hand.')
      const a = arrangeTiles(taken.tiles)
      if (!a) return fail('That is not a valid run or set.')
      if (taken.rest.length < minKeep(s)) return fail('Keep a tile to discard.')
      me.hand = taken.rest
      s.melds.push({ id: s.nextMeldId++, kind: a.kind, slots: a.slots, owner: player })
      for (const id of move.tiles) s.placedBy[id] = player
      say(`melds a ${a.kind} of ${a.slots.length}.`)
      return { ok: true, state: s }
    }

    case 'add': {
      if (s.phase !== 'play') return fail('Draw a tile first.')
      if (!me.opened) return fail('Open first before adding to melds.')
      const meld = s.melds.find((m) => m.id === move.meldId)
      if (!meld) return fail('No such meld.')
      if (s.turn.openedThisTurn && meld.owner !== player) return fail("You can't add to other players' melds on the turn you open.")
      const taken = takeFromHand(me.hand, move.tiles)
      if (!taken || taken.tiles.length === 0) return fail('Those tiles are not all in your hand.')
      const a = arrange([...pinned(meld.slots), ...taken.tiles.map((tile) => ({ tile }))], meld.kind)
      if (!a) return fail(`Those tiles don't fit that ${meld.kind}.`)
      if (taken.rest.length < minKeep(s)) return fail('Keep a tile to discard.')
      me.hand = taken.rest
      meld.slots = a.slots
      for (const id of move.tiles) s.placedBy[id] = player
      say(`adds ${taken.tiles.map(tileLabel).join(', ')} to a ${meld.kind}.`)
      return { ok: true, state: s }
    }

    case 'swapJoker': {
      if (s.phase !== 'play') return fail('Draw a tile first.')
      if (!me.opened) return fail('Open first before swapping a joker.')
      const meld = s.melds.find((m) => m.id === move.meldId)
      if (!meld) return fail('No such meld.')
      const tile = me.hand.find((t) => t.id === move.tile)
      if (!tile) return fail('That tile is not in your hand.')
      const slot = meld.slots.find((sl) => isJoker(sl.tile) && matchesSlot(tile, sl))
      if (!slot) return fail('That tile does not match a joker in this meld.')
      const joker = slot.tile
      slot.tile = tile
      me.hand = me.hand.filter((t) => t.id !== tile.id).concat(joker)
      delete s.placedBy[joker.id]
      s.placedBy[tile.id] = player
      say(`swaps ${tileLabel(tile)} for a joker.`)
      return { ok: true, state: s }
    }

    case 'discard': {
      if (s.phase !== 'play') return fail('Draw a tile first.')
      const tile = me.hand.find((t) => t.id === move.tile)
      if (!tile) return fail('That tile is not in your hand.')
      if (s.rules.takeDiscard === 'meld' && s.turn.tookDiscard !== null && me.hand.some((t) => t.id === s.turn.tookDiscard))
        return fail('You took the discard, so you must use it in a meld before you discard.')
      if (s.turn.tookDiscard === tile.id && me.hand.length > 1) return fail("You can't throw back the tile you just took.")
      if (me.hand.length === 1 && s.turn.openedThisTurn) return fail("You can't close on the turn you open.")
      me.hand = me.hand.filter((t) => t.id !== tile.id)
      s.discard.push(tile)
      say(`discards ${tileLabel(tile)}.`)
      if (me.hand.length === 0) return { ok: true, state: endRound(s, player) }
      return { ok: true, state: nextTurn(s) }
    }
  }
}

function nextTurn(s: GameState): GameState {
  s.current = (s.current + 1) % s.players.length
  s.phase = 'draw'
  s.turn = { openedThisTurn: false, tookDiscard: null }
  if (s.stock.length === 0) {
    s.log.push('The stock is empty. The round ends.')
    return endRound(s, null)
  }
  return s
}

export function endRound(s: GameState, closer: number | null): GameState {
  const mult = s.double ? 2 : 1
  const points: number[] = []
  const lines: string[][] = []
  s.players.forEach((p, i) => {
    const l: string[] = []
    const placed = s.melds.flatMap((m) => m.slots).filter((sl) => s.placedBy[sl.tile.id] === i)
    const melded = placed.reduce((sum, sl) => sum + faceValue(sl.tile), 0)
    let pts = melded * mult
    if (melded) l.push(`Melded tiles: ${melded}${mult > 1 ? ' x2' : ''}`)
    if (!isJoker(s.trump) && placed.some((sl) => sl.tile.color === s.trump.color && sl.tile.num === s.trump.num)) {
      pts += s.rules.trumpBonus * mult
      l.push(`Trump bonus: ${s.rules.trumpBonus * mult}`)
    }
    if (closer === i) {
      pts += s.rules.closeBonus * mult
      l.push(`Closing: ${s.rules.closeBonus * mult}`)
    }
    if (s.rules.handPenalty && p.hand.length) {
      const left = p.hand.reduce((sum, t) => sum + faceValue(t), 0)
      pts -= left
      l.push(`Left in hand: -${left}`)
    }
    if (!p.opened && s.rules.notOpenedPenalty) {
      pts -= s.rules.notOpenedPenalty
      l.push(`Never opened: -${s.rules.notOpenedPenalty}`)
    }
    points.push(pts)
    lines.push(l)
    p.total += pts
  })
  s.phase = 'roundOver'
  s.result = { closer, points, lines }
  s.log.push(closer === null ? 'Round over, nobody closed.' : `${s.players[closer].name} closes the round!`)
  return s
}

/** Opening points a set of candidate melds would score, or null if any is invalid. */
export function openingTotal(hand: Tile[], melds: number[][]): { total: number; hasRun: boolean } | null {
  let total = 0
  let hasRun = false
  for (const ids of melds) {
    const a = arrangeTiles(ids.map((id) => hand.find((t) => t.id === id)!).filter(Boolean))
    if (!a || a.slots.length !== ids.length) return null
    total += openingValue(a)
    hasRun ||= a.kind === 'run'
  }
  return { total, hasRun }
}
