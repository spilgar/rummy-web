import { describe, expect, it } from 'vitest'
import { type Tile, makeTiles, faceValue } from './tiles'
import { arrangeTiles, openingValue } from './melds'
import { DEFAULT_RULES, applyMove, newGame, type GameState } from './game'
import { planTurn, type BotLevel } from './bot'

const t = (color: Tile['color'], num: number | null, id = Math.floor(Math.random() * 1e9)): Tile => ({ id, color, num })
const J = (id: number): Tile => ({ id, color: null, num: null })

describe('tiles', () => {
  it('makes 106 tiles with 2 jokers', () => {
    const tiles = makeTiles()
    expect(tiles).toHaveLength(106)
    expect(tiles.filter((x) => x.num === null)).toHaveLength(2)
    expect(new Set(tiles.map((x) => x.id)).size).toBe(106)
  })
  it('values', () => {
    expect([faceValue(t('red', 1)), faceValue(t('red', 7)), faceValue(t('red', 12)), faceValue(J(1))]).toEqual([25, 5, 10, 50])
  })
})

describe('melds', () => {
  it('accepts runs and sets', () => {
    expect(arrangeTiles([t('red', 3, 1), t('red', 4, 2), t('red', 5, 3)])?.kind).toBe('run')
    expect(arrangeTiles([t('red', 7, 1), t('blue', 7, 2), t('black', 7, 3)])?.kind).toBe('set')
  })
  it('rejects bad groups', () => {
    expect(arrangeTiles([t('red', 3, 1), t('red', 4, 2)])).toBeNull()
    expect(arrangeTiles([t('red', 3, 1), t('blue', 4, 2), t('red', 5, 3)])).toBeNull()
    expect(arrangeTiles([t('red', 7, 1), t('red', 7, 2), t('black', 7, 3)])).toBeNull()
    expect(arrangeTiles([t('red', 7, 1), t('blue', 7, 2), t('black', 7, 3), t('yellow', 7, 4), t('red', 7, 5)])).toBeNull()
  })
  it('aces are low or high but never wrap', () => {
    expect(arrangeTiles([t('red', 1, 1), t('red', 2, 2), t('red', 3, 3)])?.slots.map((s) => s.num)).toEqual([1, 2, 3])
    expect(arrangeTiles([t('red', 12, 1), t('red', 13, 2), t('red', 1, 3)])?.slots.map((s) => s.num)).toEqual([12, 13, 14])
    expect(arrangeTiles([t('red', 13, 1), t('red', 1, 2), t('red', 2, 3)])).toBeNull()
  })
  it('jokers fill gaps and extend', () => {
    const gap = arrangeTiles([t('red', 4, 1), J(2), t('red', 6, 3)], 'run')!
    expect(gap.slots.map((s) => s.num)).toEqual([4, 5, 6])
    const set = arrangeTiles([t('red', 9, 1), t('blue', 9, 2), J(3)], 'set')!
    expect(set.slots).toHaveLength(3)
    expect(new Set(set.slots.map((s) => s.color)).size).toBe(3)
  })
  it('opening value: low ace 5, high ace 10, set of aces 25 each', () => {
    expect(openingValue(arrangeTiles([t('red', 1, 1), t('red', 2, 2), t('red', 3, 3)])!)).toBe(15)
    expect(openingValue(arrangeTiles([t('red', 12, 1), t('red', 13, 2), t('red', 1, 3)])!)).toBe(30)
    expect(openingValue(arrangeTiles([t('red', 1, 1), t('blue', 1, 2), t('black', 1, 3)])!)).toBe(75)
  })
})

function stateWith(hand: Tile[], rest: Tile[] = []): GameState {
  const g = newGame([{ name: 'You', isBot: false }, { name: 'Bot', isBot: true }], 1)
  g.players[g.current].hand = hand
  g.players[1 - g.current].hand = rest
  return g
}

describe('game', () => {
  it('first player starts with 15, others 14', () => {
    const g = newGame([{ name: 'A', isBot: false }, { name: 'B', isBot: true }, { name: 'C', isBot: true }], 7)
    expect(g.players.map((p) => p.hand.length).sort()).toEqual([14, 14, 15])
    expect(g.players[g.current].hand).toHaveLength(15)
    expect(g.current).toBe(0)
  })
  it('opening needs 45 points and a run', () => {
    const hand = [t('red', 10, 1), t('red', 11, 2), t('red', 12, 3), t('blue', 2, 4), t('blue', 3, 5), t('black', 9, 6)]
    const g = stateWith(hand)
    const r = applyMove(g, g.current, { type: 'open', melds: [[1, 2, 3]] })
    expect(r.ok).toBe(false)
    const big = [t('red', 13, 1), t('red', 12, 2), t('red', 11, 3), t('red', 10, 4), t('blue', 13, 5), t('black', 13, 6), t('yellow', 13, 7), t('blue', 2, 8), t('blue', 3, 9)]
    const g2 = stateWith(big)
    const ok = applyMove(g2, g2.current, { type: 'open', melds: [[1, 2, 3, 4], [5, 6, 7]] })
    expect(ok.ok).toBe(true)
    // set only, no run
    const g3 = stateWith([t('red', 13, 1), t('blue', 13, 2), t('black', 13, 3), t('red', 1, 4), t('blue', 1, 5), t('black', 1, 6), t('blue', 2, 8), t('blue', 3, 9)])
    const noRun = applyMove(g3, g3.current, { type: 'open', melds: [[1, 2, 3], [4, 5, 6]] })
    expect(noRun.ok).toBe(false)
  })
  it('cannot act out of turn or before drawing', () => {
    const g = newGame([{ name: 'A', isBot: false }, { name: 'B', isBot: true }], 3)
    expect(applyMove(g, 1 - g.current, { type: 'draw' }).ok).toBe(false)
  })
  it('discard moves the turn on; drawing is required next', () => {
    const g = newGame([{ name: 'A', isBot: false }, { name: 'B', isBot: true }], 3)
    const first = g.players[g.current].hand[0]
    const r = applyMove(g, g.current, { type: 'discard', tile: first.id })
    expect(r.ok && r.state.phase).toBe('draw')
    expect(r.ok && r.state.current).toBe(1 - g.current)
  })
  it('swaps a joker for the real tile', () => {
    const g = stateWith([
      t('red', 10, 1), t('red', 11, 2), J(3), t('red', 13, 4),
      t('blue', 13, 5), t('black', 13, 6), t('yellow', 13, 7),
      t('red', 12, 8), t('black', 2, 9),
    ])
    const opened = applyMove(g, g.current, { type: 'open', melds: [[1, 2, 3, 4], [5, 6, 7]] })
    expect(opened.ok).toBe(true)
    if (!opened.ok) return
    const swapped = applyMove(opened.state, g.current, { type: 'swapJoker', meldId: 1, tile: 8 })
    expect(swapped.ok).toBe(true)
    if (!swapped.ok) return
    expect(swapped.state.players[g.current].hand.some((x) => x.id === 3)).toBe(true) // joker back in hand
    expect(swapped.state.melds[0].slots.every((sl) => sl.tile.num !== null)).toBe(true)
    // wrong tile is refused
    expect(applyMove(opened.state, g.current, { type: 'swapJoker', meldId: 1, tile: 9 }).ok).toBe(false)
  })
  it('cannot close on the opening turn', () => {
    const g = stateWith([t('red', 13, 1), t('red', 12, 2), t('red', 11, 3), t('red', 10, 4), t('blue', 13, 5), t('black', 13, 6), t('yellow', 13, 7)])
    expect(applyMove(g, g.current, { type: 'open', melds: [[1, 2, 3, 4], [5, 6, 7]] }).ok).toBe(false)
  })
})

describe('bots play whole rounds', () => {
  it('finishes 40 random rounds without engine errors', () => {
    let closed = 0
    for (let seed = 1; seed <= 40; seed++) {
      let g = newGame([{ name: 'A', isBot: true }, { name: 'B', isBot: true }, { name: 'C', isBot: true }], seed * 101)
      let turns = 0
      while (g.phase !== 'roundOver') {
        const moves = planTurn(g, g.current)
        expect(moves.length).toBeGreaterThan(0)
        for (const m of moves) {
          const r = applyMove(g, g.current, m)
          if (!r.ok) throw new Error(`seed ${seed}: ${r.error}`)
          g = r.state
        }
        if (++turns > 400) throw new Error(`seed ${seed}: round never ended`)
      }
      const total = g.players.reduce((n, p) => n + p.hand.length, 0) + g.stock.length + g.discard.length + g.melds.reduce((n, m) => n + m.slots.length, 0) + 1
      expect(total).toBe(106) // no tile lost or duplicated (the +1 is the trump)
      if (g.result?.closer !== null) closed++
    }
    expect(closed).toBeGreaterThan(5)
  })
  it('rules config changes the opening threshold', () => {
    const rules = { ...DEFAULT_RULES, openingPoints: 50 }
    const g = newGame([{ name: 'A', isBot: false }, { name: 'B', isBot: true }], 5, rules)
    expect(g.rules.openingPoints).toBe(50)
  })
})

describe('taking the discard into a meld', () => {
  const setup = () => {
    const g = newGame([{ name: 'A', isBot: false }, { name: 'B', isBot: true }], 5)
    // A is first and holds 15. Let B move: A discards, then B (not opened) may take it.
    const a = applyMove(g, 0, { type: 'discard', tile: g.players[0].hand[0].id })
    if (!a.ok) throw new Error(a.error)
    return a.state
  }
  it('lets an unopened player take it but not keep it without melding', () => {
    const s = setup()
    const t = applyMove(s, 1, { type: 'takeDiscard' })
    expect(t.ok).toBe(true)
    if (!t.ok) return
    const other = t.state.players[1].hand.find((h) => h.id !== t.state.turn.tookDiscard)!
    const d = applyMove(t.state, 1, { type: 'discard', tile: other.id })
    expect(d.ok).toBe(false)
  })
  it('unopened players can only take the last discard; opened players any but the first', () => {
    const s = setup()
    const pile = makeTiles().slice(0, 4)
    s.discard = pile
    expect(applyMove(s, 1, { type: 'takeDiscard', index: 1 }).ok).toBe(false)
    s.players[1].opened = true
    expect(applyMove(s, 1, { type: 'takeDiscard', index: 0 }).ok).toBe(false)
    const r = applyMove(s, 1, { type: 'takeDiscard', index: 1 })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.state.discard).toHaveLength(1) // only the first remains
    expect(r.state.players[1].hand).toHaveLength(14 + 3) // the chosen tile and the two above it
    expect(r.state.turn.tookDiscard).toBe(pile[1].id)
    // The chosen tile must be melded before discarding anything.
    const other = r.state.players[1].hand.find((h) => h.id !== pile[1].id)!
    expect(applyMove(r.state, 1, { type: 'discard', tile: other.id }).ok).toBe(false)
  })
  it("'opened' mode still blocks players who have not opened", () => {
    const s = setup()
    s.rules = { ...s.rules, takeDiscard: 'opened' }
    expect(applyMove(s, 1, { type: 'takeDiscard' }).ok).toBe(false)
  })
})

describe('bot levels', () => {
  const play = (levels: BotLevel[], seed: number) => {
    let g = newGame(levels.map((_, i) => ({ name: 'B' + i, isBot: true })), seed)
    let turns = 0
    while (g.phase !== 'roundOver') {
      const moves = planTurn(g, g.current, levels[g.current])
      for (const m of moves) {
        const r = applyMove(g, g.current, m)
        if (!r.ok) throw new Error(`seed ${seed}: ${r.error}`)
        g = r.state
      }
      if (++turns > 400) throw new Error('never ended')
    }
    return g
  }
  it('easy and normal bots finish rounds and normal scores higher on average', () => {
    let easy = 0, normal = 0
    for (let seed = 1; seed <= 60; seed++) {
      const g = play(seed % 2 ? ['easy', 'normal'] : ['normal', 'easy'], seed * 31)
      g.players.forEach((p, i) => { if ((seed % 2 ? ['easy', 'normal'] : ['normal', 'easy'])[i] === 'easy') easy += p.total; else normal += p.total })
    }
    console.log('easy', easy, 'normal', normal)
    expect(normal).toBeGreaterThan(easy)
  })
})
