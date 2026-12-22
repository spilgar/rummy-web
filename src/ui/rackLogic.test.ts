import { describe, expect, it } from 'vitest'
import type { Tile } from '../engine/tiles'
import { COLS, WIDE_COLS, reflowRack, autoSort, emptyRack, groupsOf, moveTile, pickGroups, syncRack } from './rackLogic'

const tile = (id: number, color: Tile['color'], num: number | null): Tile => ({ id, color, num })

describe('syncRack', () => {
  it('places a new hand from the left', () => {
    const r = syncRack(emptyRack(), [10, 11, 12])
    expect(r.slice(0, 4)).toEqual([10, 11, 12, null])
  })
  it('keeps tiles where the player put them, drops tiles that left, appends new ones', () => {
    let r = syncRack(emptyRack(), [1, 2, 3])
    r = moveTile(r, 0, 5) // 1 goes to slot 5, slot 0 is now empty
    r = syncRack(r, [1, 3, 4]) // 2 left the hand, 4 arrived
    expect(r[5]).toBe(1)
    expect(r[2]).toBe(3)
    expect(r[1]).toBeNull()
    expect(r[6]).toBe(4) // after the last tile, not in the gap
  })
  it('falls back to any free slot when the end is full', () => {
    const n = emptyRack().length
    const full = emptyRack().map((_, i) => (i >= n - 2 ? 100 + i : null))
    const r = syncRack(full, [100 + n - 2, 100 + n - 1, 7])
    expect(r.filter((x) => x === 7)).toHaveLength(1)
    expect(r.indexOf(7)).toBe(0)
  })
})

describe('moveTile', () => {
  const rackOf = (cells: (number | null)[]) => {
    const r = emptyRack()
    cells.forEach((c, i) => { r[i] = c })
    return r
  }
  it('moves into an empty slot', () => {
    const r = moveTile(rackOf([1, 2, 3]), 0, 9)
    expect(r[0]).toBeNull()
    expect(r[9]).toBe(1)
  })
  it('makes room on a drop: neighbours slide into the nearest gap', () => {
    // 1 2 3 4 _ : drag 4 onto slot 1 -> 1 4 2 3 _
    expect(moveTile(rackOf([1, 2, 3, 4]), 3, 1).slice(0, 5)).toEqual([1, 4, 2, 3, null])
    // drag 1 onto slot 2 (to its right): the gap it left closes -> 2 3 1 4
    expect(moveTile(rackOf([1, 2, 3, 4]), 0, 2).slice(0, 4)).toEqual([2, 3, 1, 4])
  })
  it('slides toward the left gap when that is nearer', () => {
    // _ 1 2 3 4 5 _ : drag 5 from row 1 onto slot 4 (tile 4): gap at 0 is far, gap at 6 is near
    const r = rackOf([null, 1, 2, 3, 4, 5, null])
    const from = COLS + 3
    r[from] = 9
    const next = moveTile(r, from, 5)
    expect(next.slice(0, 7)).toEqual([null, 1, 2, 3, 4, 9, 5])
  })
  it('swaps only when the target row is completely full', () => {
    const r = emptyRack()
    for (let i = 0; i < COLS; i++) r[i] = i + 1
    r[COLS] = 99
    const next = moveTile(r, COLS, 3)
    expect(next[3]).toBe(99)
    expect(next[COLS]).toBe(4)
  })
  it('never glues a loose tile to a run of the same colour', () => {
    const h = [tile(1, 'red', 6), ...[9, 10, 11, 12, 13].map((n, i) => tile(10 + i, 'red', n)), tile(20, 'red', 9)]
    const gs = groupsOf(autoSort(h, 'runs')).map((g) => g.ids)
    expect(gs).toContainEqual([10, 11, 12, 13, 14]) // the run stands alone
    expect(gs.flat().sort((a, b) => a - b)).toEqual([1, 10, 11, 12, 13, 14, 20])
  })
  it('puts 12-13-1 in one chain', () => {
    const h = [tile(1, 'blue', 12), tile(2, 'blue', 13), tile(3, 'blue', 1)]
    expect(groupsOf(autoSort(h, 'runs')).map((g) => g.ids)).toEqual([[1, 2, 3]])
  })
  it('keeps every tile exactly once', () => {
    const r = rackOf([1, 2, 3, 4, 5, 6])
    const next = moveTile(r, 5, 0)
    expect(next.filter((x) => x !== null).sort()).toEqual([1, 2, 3, 4, 5, 6])
  })
  it('ignores empty or identical sources', () => {
    const r = syncRack(emptyRack(), [1])
    expect(moveTile(r, 4, 5)).toBe(r)
    expect(moveTile(r, 0, 0)).toBe(r)
  })
})

describe('groupsOf', () => {
  it('splits on gaps and at row ends', () => {
    const r = emptyRack()
    ;[0, 1, 2].forEach((s, i) => (r[s] = i + 1))
    ;[5, 6].forEach((s, i) => (r[s] = 10 + i))
    r[COLS - 1] = 20 // last column of row 0
    r[COLS] = 21 // first column of row 1: different row, so a different group
    const gs = groupsOf(r)
    expect(gs.map((g) => g.ids)).toEqual([[1, 2, 3], [10, 11], [20], [21]])
    expect(gs[3].row).toBe(1)
    expect(gs[1].col).toBe(5)
  })
})

describe('narrow layout (8 columns)', () => {
  it('groups, moves and sorts by the given column count', () => {
    const r = emptyRack()
    ;[0, 1, 2, 3].forEach((s) => (r[s] = s + 1)) // row 0, cols 0-3
    r[8] = 9 // row 1 col 0, adjacent in memory only if cols were 16
    expect(groupsOf(r, 8).map((g) => g.ids)).toEqual([[1, 2, 3, 4], [9]])
    expect(groupsOf(r, 16).map((g) => g.ids)).toEqual([[1, 2, 3, 4], [9]])
    const run = Array.from({ length: 10 }, (_, i) => tile(i, 'red', i + 1))
    const gs = groupsOf(autoSort(run, 'runs', 8), 8)
    expect(gs.map((g) => g.ids.length)).toEqual([8, 2]) // a family longer than a row wraps
    expect(gs[1].row).toBe(1)
  })
})

describe('autoSort', () => {
  const hand = [tile(1, 'blue', 5), tile(2, 'red', 7), tile(3, 'red', 3), tile(4, 'blue', 5), tile(5, null, null), tile(6, 'red', 4)]
  it('puts a colour family that could be a run apart; loose tiles stay together, jokers last', () => {
    const gs = groupsOf(autoSort(hand, 'runs'))
    expect(gs.map((g) => g.ids)).toEqual([[3, 6, 2], [1, 4, 5]])
  })
  it('keeps pairs of the same number apart for sets', () => {
    const gs = groupsOf(autoSort(hand, 'sets'))
    expect(gs.map((g) => g.ids)).toEqual([[3, 6], [1, 4], [2, 5]])
  })
  it('reflows a rack between 10 and 14 columns without losing tiles', () => {
    const r = emptyRack(14)
    r[0] = 1; r[13] = 2; r[14] = 3; r[27] = 4
    const narrow = reflowRack(r, WIDE_COLS, COLS)
    expect(narrow).toHaveLength(20)
    expect(narrow.filter((x) => x !== null).sort()).toEqual([1, 2, 3, 4])
    expect(narrow[0]).toBe(1)
    expect(narrow[10]).toBe(3)
    const wide = reflowRack(narrow, COLS, WIDE_COLS)
    expect(wide).toHaveLength(28)
    expect(wide.filter((x) => x !== null).sort()).toEqual([1, 2, 3, 4])
  })
  it('reflows a rack that grew past two rows without losing tiles', () => {
    const r = emptyRack(COLS)
    for (let i = 0; i < 26; i++) r[i] = i // 26 tiles: two full rows plus two extra slots
    const wide = reflowRack(r, COLS, WIDE_COLS)
    expect(wide.filter((x) => x !== null).sort((a, b) => a! - b!)).toEqual(Array.from({ length: 26 }, (_, i) => i))
    const back = reflowRack(wide, WIDE_COLS, COLS)
    expect(back.filter((x) => x !== null)).toHaveLength(26)
  })
  it('keeps every tile exactly once', () => {
    const r = autoSort(hand, 'runs').filter((x) => x !== null)
    expect(r.sort()).toEqual([1, 2, 3, 4, 5, 6])
  })
  it('does not split a family across rows when it fits on the next one', () => {
    const many = Array.from({ length: 20 }, (_, i) => tile(i, i < 10 ? 'red' : 'blue', (i % 10) + 1))
    const gs = groupsOf(autoSort(many, 'runs'))
    expect(gs.map((g) => g.ids.length)).toEqual([10, 10])
    expect(gs[1].row).toBe(1)
  })
  it('makes exactly two rows for the column count', () => {
    expect(emptyRack(12)).toHaveLength(24)
    expect(emptyRack()).toHaveLength(20) // 2 rows of the default 10
  })
  it('fits any 15-tile hand in 2 rows of 14 and 3 rows of 10 (500 random deals, both sort modes)', () => {
    let seed = 7
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
    const deck: Tile[] = []
    let id = 0
    for (let copy = 0; copy < 2; copy++)
      for (const color of ['red', 'yellow', 'blue', 'black'] as const)
        for (let num = 1; num <= 13; num++) deck.push(tile(id++, color, num))
    deck.push(tile(id++, null, null), tile(id++, null, null))
    for (let n = 0; n < 500; n++) {
      const d = deck.slice()
      for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [d[i], d[j]] = [d[j], d[i]] }
      const hand = d.slice(0, 15)
      for (const mode of ['runs', 'sets'] as const) {
        for (const [cols, rows] of [[14, 2], [10, 3]]) {
          const r = autoSort(hand, mode, cols, rows)
          expect(r).toHaveLength(cols * rows) // nothing spilled into extra slots
          expect(r.filter((x) => x !== null).sort()).toEqual(hand.map((x) => x.id).sort())
        }
      }
    }
  })
})

import { mates } from './DiscardsSheet'
describe('discard hints', () => {
  it('finds rack pairs that make a meld with a discard', () => {
    const T = (color: 'red' | 'blue' | 'black' | 'yellow', num: number, id: number) => ({ id, color, num }) as never
    const hand = [T('red', 5, 1), T('red', 6, 2), T('blue', 9, 3), T('blue', 7, 4), T('black', 7, 5)]
    expect(mates(T('red', 7, 10), hand).length).toBe(2) // red 5-6-7 and 7s
    expect(mates(T('yellow', 1, 11), hand)).toEqual([])
  })
  it('re-lays a 2-row rack as 3 rows and back without losing tiles', () => {
    const r = emptyRack(WIDE_COLS, 2)
    r[0] = 1; r[5] = 2; r[WIDE_COLS + 3] = 3
    const tall = reflowRack(r, WIDE_COLS, WIDE_COLS, 3)
    expect(tall.length).toBe(WIDE_COLS * 3)
    expect(tall.filter((x) => x !== null).sort()).toEqual([1, 2, 3])
    const flat = reflowRack(tall, WIDE_COLS, WIDE_COLS, 2)
    expect(flat.length).toBe(WIDE_COLS * 2)
    expect(flat.filter((x) => x !== null).length).toBe(3)
  })
})

describe('finished groups survive the board changing under them', () => {
  const isMeld = (ids: number[]) => ids.length >= 3 && ids.every((id) => Math.floor(id / 10) === Math.floor(ids[0] / 10))
  const rackOf = (cols: number, ...rows: (number | null)[][]) => rows.flatMap((r) => [...r, ...Array<null>(cols - r.length).fill(null)])
  const ids = (r: (number | null)[], cols: number) => groupsOf(r, cols).map((g) => g.ids)

  it('moves the tiles of a lost row to free space, not into the gaps between groups', () => {
    const r = rackOf(10, [11, 12, 13, null, 21, 22, null, 31], [41, 42], [51, 61])
    const next = reflowRack(r, 10, 10, 2, isMeld)
    expect(next).toHaveLength(20)
    expect(ids(next, 10)).toEqual([[11, 12, 13], [21, 22], [31], [41, 42], [51, 61]])
  })
  it('keeps the row when dropping it would break up a group', () => {
    const r = rackOf(14, [11, 12, 13, null, 21, 22, 23, null, 31, null, 32, null, 33], [41, 42])
    expect(reflowRack(r, 14, 14, 1, isMeld)).toBe(r)
  })
  it('keeps every group whole when the phone rotates', () => {
    const r = rackOf(10, [11, 12, 13, 14, null, 21, 22, 23], [31, 32, 33, null, 41, 51, 61], [71, 72, 73])
    const wide = reflowRack(r, 10, 14, 2, isMeld)
    expect(wide).toHaveLength(28)
    expect(ids(wide, 14).map((g) => g.join()).sort()).toEqual(['11,12,13,14', '21,22,23', '31,32,33', '41,51,61', '71,72,73'])
  })
  it('packs loose tiles but never against a finished group when gaps run out', () => {
    const r = rackOf(10, [11, 12, 13, null, 21, null, 31, null, 41, null], [51, null, 61, null, 71, null, 81, null, 91], [101, null, 111, null, 121, null, 131, null, 141])
    const next = reflowRack(r, 10, 14, 2, isMeld)
    expect(next.filter((x) => x !== null)).toHaveLength(16)
    expect(ids(next, 14)).toContainEqual([11, 12, 13])
  })
  it('puts a drawn tile after a gap when the last tiles are a finished group', () => {
    const next = syncRack(rackOf(10, [21, 22], [11, 12, 13]), [21, 22, 11, 12, 13, 99], 10, isMeld)
    expect(ids(next, 10)).toEqual([[21, 22], [11, 12, 13], [99]])
  })
})

describe('pickGroups', () => {
  const g = (ids: number[], value: number, run = false) => ({ ids, value, run })
  const opening = { keep: 2, minValue: 45, needsRun: true, mustUse: null }
  const melding = { keep: 1, minValue: 0, needsRun: false, mustUse: null }
  it('takes every group when enough tiles stay in hand', () => {
    expect(pickGroups([g([1, 2, 3], 30, true), g([4, 5, 6], 30)], { ...opening, handSize: 15 })).toHaveLength(2)
  })
  it('holds a group back rather than leave too few tiles', () => {
    const picked = pickGroups([g([1, 2, 3], 15), g([4, 5, 6, 7], 20)], { ...melding, handSize: 7 })
    expect(picked.map((x) => x.ids)).toEqual([[4, 5, 6, 7]])
  })
  it('offers nothing without enough points, without a run, or with nothing left to discard', () => {
    expect(pickGroups([g([1, 2, 3], 30, true)], { ...opening, handSize: 15 })).toEqual([])
    expect(pickGroups([g([1, 2, 3], 75)], { ...opening, handSize: 15 })).toEqual([])
    expect(pickGroups([g([1, 2, 3], 15)], { ...melding, handSize: 3 })).toEqual([])
  })
  it('keeps the group with the discard you must use', () => {
    const picked = pickGroups([g([1, 2, 3], 15), g([4, 5, 6, 7], 20)], { ...melding, handSize: 7, mustUse: 2 })
    expect(picked.map((x) => x.ids)).toEqual([[1, 2, 3]])
  })
})
