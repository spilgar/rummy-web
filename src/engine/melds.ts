// Meld validation. Given some tiles, work out whether they form a run or a set
// and what each joker stands for.

import { COLORS, type Color, type Tile, isJoker } from './tiles'

export type MeldKind = 'run' | 'set'

/**
 * One position in a meld. For runs, num 14 means an ace played high (12-13-1).
 * For a real tile, color/num match the tile (except an ace at 14).
 * For a joker, color/num are what it stands for.
 */
export interface Slot {
  tile: Tile
  color: Color
  num: number
}

export interface Arranged {
  kind: MeldKind
  slots: Slot[]
}

/** A tile going into a meld. `fixed` pins a joker that already stands for something. */
export interface Item {
  tile: Tile
  fixed?: { color: Color; num: number }
}

export function arrangeRun(items: Item[]): Arranged | null {
  if (items.length < 3) return null
  const free = items.filter((i) => isJoker(i.tile) && !i.fixed)
  const reals = items.filter((i) => !isJoker(i.tile) || i.fixed)
  if (reals.length === 0) return null

  const colorOf = (i: Item) => (i.fixed ? i.fixed.color : i.tile.color!)
  const color = colorOf(reals[0])
  if (reals.some((i) => colorOf(i) !== color)) return null

  // An ace can sit low (1) or high (14). Try low first, then high.
  for (const aceHigh of [false, true]) {
    const placed = reals.map((i) => {
      const num = i.fixed ? i.fixed.num : i.tile.num!
      return { item: i, pos: num === 1 && aceHigh && !i.fixed ? 14 : num }
    })
    const positions = placed.map((p) => p.pos).sort((a, b) => a - b)
    if (new Set(positions).size !== positions.length) continue
    let low = positions[0]
    let high = positions[positions.length - 1]
    if (low === 1 && high === 14) continue
    const gaps = high - low + 1 - positions.length
    let extra = free.length - gaps
    if (extra < 0) continue
    // Leftover jokers extend the run, high end first.
    while (extra > 0 && high < (low === 1 ? 13 : 14)) { high++; extra-- }
    while (extra > 0 && low > (high === 14 ? 2 : 1)) { low--; extra-- }
    if (extra > 0) continue

    const byPos = new Map(placed.map((p) => [p.pos, p.item.tile]))
    const jokers = free.map((i) => i.tile)
    const slots: Slot[] = []
    for (let pos = low; pos <= high; pos++) {
      const tile = byPos.get(pos) ?? jokers.shift()!
      slots.push({ tile, color, num: pos })
    }
    return { kind: 'run', slots }
  }
  return null
}

export function arrangeSet(items: Item[]): Arranged | null {
  if (items.length < 3 || items.length > 4) return null
  const free = items.filter((i) => isJoker(i.tile) && !i.fixed)
  const reals = items.filter((i) => !isJoker(i.tile) || i.fixed)
  if (reals.length === 0) return null
  const numOf = (i: Item) => (i.fixed ? i.fixed.num : i.tile.num!)
  const colorOf = (i: Item) => (i.fixed ? i.fixed.color : i.tile.color!)
  const num = numOf(reals[0])
  if (num === 14 || reals.some((i) => numOf(i) !== num)) return null
  const used = reals.map(colorOf)
  if (new Set(used).size !== used.length) return null
  const missing = COLORS.filter((c) => !used.includes(c))
  const slots: Slot[] = reals.map((i) => ({ tile: i.tile, color: colorOf(i), num }))
  free.forEach((i, k) => slots.push({ tile: i.tile, color: missing[k], num }))
  return { kind: 'set', slots }
}

/** Try both kinds. Prefers a set when 2+ real tiles share a number, a run otherwise. */
export function arrange(items: Item[], kind?: MeldKind): Arranged | null {
  if (kind === 'run') return arrangeRun(items)
  if (kind === 'set') return arrangeSet(items)
  const reals = items.filter((i) => !isJoker(i.tile) || i.fixed)
  const nums = reals.map((i) => (i.fixed ? i.fixed.num : i.tile.num))
  const setFirst = reals.length >= 2 && nums.every((n) => n === nums[0])
  return setFirst
    ? arrangeSet(items) ?? arrangeRun(items)
    : arrangeRun(items) ?? arrangeSet(items)
}

export const arrangeTiles = (tiles: Tile[], kind?: MeldKind) =>
  arrange(tiles.map((tile) => ({ tile })), kind)

/** Points a slot counts toward the opening meld (jokers count as what they stand for). */
export function openingSlotValue(kind: MeldKind, s: Slot): number {
  if (kind === 'run') {
    if (s.num === 1) return 5
    if (s.num === 14) return 10
  } else if (s.num === 1) return 25
  return s.num >= 10 ? 10 : 5
}

export const openingValue = (m: Arranged) =>
  m.slots.reduce((sum, s) => sum + openingSlotValue(m.kind, s), 0)

/** Turn a meld already on the table back into items, keeping each joker pinned. */
export const pinned = (slots: Slot[]): Item[] =>
  slots.map((s) => (isJoker(s.tile) ? { tile: s.tile, fixed: { color: s.color, num: s.num } } : { tile: s.tile }))

/** Does this real tile match what a joker in this slot stands for? */
export function matchesSlot(tile: Tile, s: Slot): boolean {
  if (isJoker(tile)) return false
  const num = s.num === 14 ? 1 : s.num
  return tile.color === s.color && tile.num === num
}
