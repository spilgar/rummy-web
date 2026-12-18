// The game itself: state, moves and scoring. Pure functions only, so the same
// code can run in the browser, in tests, in a bot, or later on a server.

import { msg, type Params } from '../i18n/msg'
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

const kinds = (k: string) => ({ kind: msg(`kind.${k}`), kindDef: msg(`kindDef.${k}`), kindIndef: msg(`kindIndef.${k}`) })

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
    log: [msg('log.round', { n: prev.round + 1, trump: tileLabel(trump), dbl: double ? msg('log.dbl') : '', p: players[first].name })],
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
  if (state.phase === 'roundOver') return fail(msg('err.over'))
  if (player !== state.current) return fail(msg('err.notTurn'))
  const s: GameState = structuredClone(state)
  const me = s.players[player]
  const say = (key: string, params: Params = {}) => s.log.push(msg(key, { p: me.name, ...params }))

  switch (move.type) {
    case 'draw': {
      if (s.phase !== 'draw') return fail(msg('err.drewAlready'))
      const t = s.stock.pop()
      if (!t) return fail(msg('err.stockEmpty'))
      me.hand.push(t)
      s.phase = 'play'
      say('log.draw')
      return { ok: true, state: s }
    }

    case 'takeDiscard': {
      if (s.phase !== 'draw') return fail(msg('err.drewAlready'))
      if (s.rules.takeDiscard === 'opened' && !me.opened) return fail(msg('err.takeOpened'))
      if (!s.discard.length) return fail(msg('err.discardEmpty'))
      const index = move.index ?? s.discard.length - 1
      if (!Number.isInteger(index) || index < 0 || index >= s.discard.length) return fail(msg('err.noDiscard'))
      const last = s.discard.length - 1
      if (s.rules.takeDiscard !== 'meld' && index !== last) return fail(msg('err.onlyLast'))
      if (s.rules.takeDiscard === 'meld') {
        if (!me.opened && index !== last) return fail(msg('err.onlyLastBefore'))
        if (me.opened && index === 0 && last > 0) return fail("You can't take the first discard of the round.")
      }
      const taken = s.discard.splice(index)
      const t = taken[0]
      me.hand.push(...taken)
      s.phase = 'play'
      s.turn.tookDiscard = t.id
      if (taken.length > 1) say('log.takeN', { tile: tileLabel(t), more: taken.length - 1 }); else say('log.take1', { tile: tileLabel(t) })
      return { ok: true, state: s }
    }

    case 'open': {
      if (s.phase !== 'play') return fail(msg('err.drawFirst'))
      if (me.opened) return fail(msg('err.alreadyOpened'))
      if (move.melds.length === 0) return fail(msg('err.addOne'))
      const all = move.melds.flat()
      const taken = takeFromHand(me.hand, all)
      if (!taken) return fail(msg('err.notInHand'))
      let total = 0
      let hasRun = false
      const made: TableMeld[] = []
      for (const ids of move.melds) {
        const a = arrangeTiles(ids.map((id) => taken.tiles.find((t) => t.id === id)!))
        if (!a) return fail(msg('err.badMeld'))
        total += openingValue(a)
        hasRun ||= a.kind === 'run'
        made.push({ id: s.nextMeldId++, kind: a.kind, slots: a.slots, owner: player })
      }
      if (total < s.rules.openingPoints) return fail(msg('err.openPoints', { n: s.rules.openingPoints, total }))
      if (s.rules.openingNeedsRun && !hasRun) return fail(msg('err.openRun'))
      if (taken.rest.length < 2) return fail(msg('err.keep2'))
      me.hand = taken.rest
      me.opened = true
      s.turn.openedThisTurn = true
      s.melds.push(...made)
      for (const id of all) s.placedBy[id] = player
      say('log.open', { n: total })
      return { ok: true, state: s }
    }

    case 'meld': {
      if (s.phase !== 'play') return fail(msg('err.drawFirst'))
      if (!me.opened) return fail(msg('err.openFirstPts', { n: s.rules.openingPoints }))
      const taken = takeFromHand(me.hand, move.tiles)
      if (!taken) return fail(msg('err.notInHand'))
      const a = arrangeTiles(taken.tiles)
      if (!a) return fail(msg('err.notValid'))
      if (taken.rest.length < minKeep(s)) return fail(msg('err.keepOne'))
      me.hand = taken.rest
      s.melds.push({ id: s.nextMeldId++, kind: a.kind, slots: a.slots, owner: player })
      for (const id of move.tiles) s.placedBy[id] = player
      say('log.meld', { ...kinds(a.kind), n: a.slots.length })
      return { ok: true, state: s }
    }

    case 'add': {
      if (s.phase !== 'play') return fail(msg('err.drawFirst'))
      if (!me.opened) return fail(msg('err.openFirstAdd'))
      const meld = s.melds.find((m) => m.id === move.meldId)
      if (!meld) return fail(msg('ui.noMeld'))
      if (s.turn.openedThisTurn && meld.owner !== player) return fail(msg('err.noOthers'))
      const taken = takeFromHand(me.hand, move.tiles)
      if (!taken || taken.tiles.length === 0) return fail(msg('err.notInHand'))
      const a = arrange([...pinned(meld.slots), ...taken.tiles.map((tile) => ({ tile }))], meld.kind)
      if (!a) return fail(msg('err.dontFit', kinds(meld.kind)))
      if (taken.rest.length < minKeep(s)) return fail(msg('err.keepOne'))
      me.hand = taken.rest
      meld.slots = a.slots
      for (const id of move.tiles) s.placedBy[id] = player
      say('log.add', { ...kinds(meld.kind), tiles: taken.tiles.map(tileLabel).join(', ') })
      return { ok: true, state: s }
    }

    case 'swapJoker': {
      if (s.phase !== 'play') return fail(msg('err.drawFirst'))
      if (!me.opened) return fail(msg('err.openFirstSwap'))
      const meld = s.melds.find((m) => m.id === move.meldId)
      if (!meld) return fail(msg('ui.noMeld'))
      const tile = me.hand.find((t) => t.id === move.tile)
      if (!tile) return fail(msg('err.tileNotInHand'))
      const slot = meld.slots.find((sl) => isJoker(sl.tile) && matchesSlot(tile, sl))
      if (!slot) return fail(msg('err.noJokerMatch'))
      const joker = slot.tile
      slot.tile = tile
      me.hand = me.hand.filter((t) => t.id !== tile.id).concat(joker)
      delete s.placedBy[joker.id]
      s.placedBy[tile.id] = player
      say('log.swap', { tile: tileLabel(tile) })
      return { ok: true, state: s }
    }

    case 'discard': {
      if (s.phase !== 'play') return fail(msg('err.drawFirst'))
      const tile = me.hand.find((t) => t.id === move.tile)
      if (!tile) return fail(msg('err.tileNotInHand'))
      if (s.rules.takeDiscard === 'meld' && s.turn.tookDiscard !== null && me.hand.some((t) => t.id === s.turn.tookDiscard))
        return fail(msg('err.mustUse'))
      if (s.turn.tookDiscard === tile.id && me.hand.length > 1) return fail("You can't throw back the tile you just took.")
      if (me.hand.length === 1 && s.turn.openedThisTurn) return fail("You can't close on the turn you open.")
      me.hand = me.hand.filter((t) => t.id !== tile.id)
      s.discard.push(tile)
      say('log.discard', { tile: tileLabel(tile) })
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
    s.log.push(msg('log.stockEmpty'))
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
    if (melded) l.push(msg(mult > 1 ? 'sc.meldedX2' : 'sc.melded', { n: melded }))
    if (!isJoker(s.trump) && placed.some((sl) => sl.tile.color === s.trump.color && sl.tile.num === s.trump.num)) {
      pts += s.rules.trumpBonus * mult
      l.push(msg('sc.trump', { n: s.rules.trumpBonus * mult }))
    }
    if (closer === i) {
      pts += s.rules.closeBonus * mult
      l.push(msg('sc.closing', { n: s.rules.closeBonus * mult }))
    }
    if (s.rules.handPenalty && p.hand.length) {
      const left = p.hand.reduce((sum, t) => sum + faceValue(t), 0)
      pts -= left
      l.push(msg('sc.hand', { n: left }))
    }
    if (!p.opened && s.rules.notOpenedPenalty) {
      pts -= s.rules.notOpenedPenalty
      l.push(msg('sc.never', { n: s.rules.notOpenedPenalty }))
    }
    points.push(pts)
    lines.push(l)
    p.total += pts
  })
  s.phase = 'roundOver'
  s.result = { closer, points, lines }
  s.log.push(closer === null ? msg('log.nobody') : msg('log.closes', { p: s.players[closer].name }))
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
