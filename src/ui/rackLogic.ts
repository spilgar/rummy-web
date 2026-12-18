// The rack: a board of slots the player arranges tiles on. Pure functions, so the
// drag-and-drop component only has to call them. Empty slots act as gaps, and
// each run of neighbouring tiles in a row is a "group" (a meld candidate).

import { COLORS, type Tile, isJoker } from '../engine/tiles'

/**
 * The rack has 14 slots per row. Landscape and desktop show 2 rows; a phone in portrait shows
 * 3 smaller rows so the 15 tiles of a hand have plenty of room for gaps between groups.
 * (COLS is the older portrait width, 12; saved racks are re-laid from it.)
 */
export const COLS = 12
export const WIDE_COLS = 14
export const ROWS = 2
export const TALL_ROWS = 3

/** Tile ids by slot, or null for an empty slot. Slot i sits in row floor(i / COLS). */
export type Rack = (number | null)[]

export const emptyRack = (cols = COLS, rows = ROWS): Rack => Array<number | null>(cols * rows).fill(null)

/**
 * Make the rack match the hand: tiles that left the hand are removed, new tiles
 * go to the first free slot after the last tile (or any free slot if that is full).
 * Tiles already on the rack never move.
 */
/** Re-lay a rack with a different number of columns, row by row. Tiles that no longer fit in their row move to the nearest free slot. */
export function reflowRack(rack: Rack, fromCols: number, toCols: number, toRows = ROWS): Rack {
  if (fromCols === toCols && rack.length === toCols * toRows) return rack
  const rows = Math.ceil(rack.length / fromCols) // a hand bigger than the board adds slots at the end
  const next = emptyRack(toCols, toRows)
  const spill: number[] = []
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < fromCols; c++) {
      const id = rack[r * fromCols + c] ?? null
      if (id === null) continue
      if (c < toCols && r < toRows) next[r * toCols + c] = id
      else spill.push(id)
    }
  }
  for (const id of spill) {
    const slot = next.indexOf(null)
    if (slot < 0) next.push(id)
    else next[slot] = id
  }
  return next
}

export function syncRack(rack: Rack, handIds: number[]): Rack {
  const inHand = new Set(handIds)
  const next = rack.map((id) => (id !== null && inHand.has(id) ? id : null))
  const placed = new Set(next.filter((id): id is number => id !== null))
  let last = -1
  next.forEach((id, i) => { if (id !== null) last = i })
  for (const id of handIds) {
    if (placed.has(id)) continue
    let slot = next.findIndex((v, i) => i > last && v === null)
    if (slot < 0) slot = next.indexOf(null)
    if (slot < 0) { next.push(id); slot = next.length - 1 }
    next[slot] = id
    last = Math.max(last, slot)
  }
  return next
}

/**
 * Move the tile in slot `from` to slot `to`. An empty target just takes the tile.
 * An occupied target makes room like a list reorder: neighbours in that row slide
 * toward the nearest gap. If the target row is completely full, the two tiles swap.
 */
export function moveTile(rack: Rack, from: number, to: number, cols = COLS): Rack {
  if (from === to || from < 0 || to < 0 || to >= rack.length || rack[from] === null) return rack
  const id = rack[from]
  const next = rack.slice()
  next[from] = null
  if (next[to] === null) {
    next[to] = id
    return next
  }
  const row = Math.floor(to / cols)
  const lo = row * cols
  const hi = Math.min(lo + cols, rack.length) - 1
  let right = -1
  for (let j = to + 1; j <= hi; j++) if (next[j] === null) { right = j; break }
  let left = -1
  for (let j = to - 1; j >= lo; j--) if (next[j] === null) { left = j; break }
  if (right < 0 && left < 0) {
    const swapped = rack.slice()
    swapped[to] = id
    swapped[from] = rack[to]
    return swapped
  }
  // Nearest gap wins; on a tie, use the gap the tile just left so it behaves like a list reorder.
  const cameFromLeft = Math.floor(from / cols) === row && from < to
  const dr = right - to
  const dl = to - left
  if (right >= 0 && (left < 0 || dr < dl || (dr === dl && !cameFromLeft))) {
    for (let j = right; j > to; j--) next[j] = next[j - 1]
  } else {
    for (let j = left; j < to; j++) next[j] = next[j + 1]
  }
  next[to] = id
  return next
}

export interface Group {
  ids: number[]
  row: number
  /** Column of the first tile. */
  col: number
}

/** Neighbouring tiles in the same row, split by empty slots. Groups never wrap to the next row. */
export function groupsOf(rack: Rack, cols = COLS): Group[] {
  const out: Group[] = []
  const rows = Math.ceil(rack.length / cols)
  for (let row = 0; row < rows; row++) {
    let cur: Group | null = null
    for (let col = 0; col < cols; col++) {
      const id = rack[row * cols + col] ?? null
      if (id === null) { cur = null; continue }
      if (!cur) { cur = { ids: [], row, col }; out.push(cur) }
      cur.ids.push(id)
    }
  }
  return out
}

export type SortMode = 'runs' | 'sets'

/**
 * Sort the whole hand and lay it out with a gap between the families that could become a
 * meld: by colour then number for runs, by number then colour for sets. Jokers go last.
 * Loose tiles that cannot form anything on their own sit together without gaps, so a hand
 * of 15 always fits in two rows. A family that could be a meld is never split across rows.
 */
export function autoSort(tiles: Tile[], mode: SortMode, cols = COLS, rows = ROWS): Rack {
  const colorIdx = (t: Tile) => COLORS.indexOf(t.color!)
  const sorted = tiles.slice().sort((a, b) => {
    if (isJoker(a) !== isJoker(b)) return isJoker(a) ? 1 : -1
    return mode === 'runs'
      ? colorIdx(a) - colorIdx(b) || a.num! - b.num!
      : a.num! - b.num! || colorIdx(a) - colorIdx(b)
  })
  const familyOf = (t: Tile) => (isJoker(t) ? 'joker' : mode === 'runs' ? t.color! : String(t.num))
  const families: Tile[][] = []
  for (const t of sorted) {
    const last = families.at(-1)
    if (last && familyOf(last[0]) === familyOf(t)) last.push(t)
    else families.push([t])
  }
  // Split each family into chains that could stand alone as a group, so a loose tile never ends up
  // glued to a run (which would make the whole neighbourhood an invalid group): a colour becomes
  // runs of consecutive numbers, a number becomes distinct colours; duplicates go in a chain of their own.
  const splitFamily = (fam: Tile[]): Tile[][] => {
    if (isJoker(fam[0])) return [fam]
    const uniq: Tile[] = []
    const extras: Tile[] = []
    for (const t of fam) {
      const dup = mode === 'runs' ? uniq.some((u) => u.num === t.num) : uniq.some((u) => u.color === t.color)
      ;(dup ? extras : uniq).push(t)
    }
    const out: Tile[][] = []
    if (mode === 'runs') {
      for (const t of uniq) {
        const last = out.at(-1)
        if (last && last.at(-1)!.num === t.num! - 1) last.push(t)
        else out.push([t])
      }
      // An ace can also sit after the king: 12-13-1.
      const first = out[0], last = out.at(-1)!
      if (out.length > 1 && first.length === 1 && first[0].num === 1 && last.length >= 2 && last.at(-1)!.num === 13) {
        out.shift()
        last.push(first[0])
      }
    } else out.push(uniq)
    if (extras.length) out.push(extras)
    return out
  }
  const chains = families.flatMap((fam, fi) => splitFamily(fam).map((c) => ({ tiles: c, fi, famSize: fam.length })))

  // Try the roomiest layout first and fall back to denser ones until everything fits in two rows.
  // A run needs 3 tiles of a colour; a set needs 2 of a number plus one more to come.
  const attempts = [
    { minGroup: mode === 'runs' ? 3 : 2, pad: true },
    { minGroup: 3, pad: true },
    { minGroup: 3, pad: false },
    { minGroup: Infinity, pad: false }, // no gaps at all: always fits
  ]
  const layout = (minGroup: number, pad: boolean): Rack | null => {
    const rack = emptyRack(cols, rows)
    const big = (f: Tile[]) => f.length >= minGroup
    type Chain = (typeof chains)[number]
    // A gap separates families that could form a group, and chains inside a family when one is a real run/set.
    const gapBetween = (a: Chain, b: Chain) => (a.fi === b.fi ? big(a.tiles) || big(b.tiles) : a.famSize >= minGroup || b.famSize >= minGroup)
    let pos = 0
    for (let i = 0; i < chains.length; i++) {
      const fam = chains[i].tiles
      const col = pos % cols
      if (pad && big(fam) && col > 0 && col + fam.length > cols) pos += cols - col
      for (const t of fam) {
        if (pos >= rack.length) return null
        rack[pos++] = t.id
      }
      const next = chains[i + 1]
      if (next && gapBetween(chains[i], next)) pos++ // gap
    }
    return rack
  }
  for (const a of attempts) {
    const r = layout(a.minGroup, a.pad)
    if (r) return r
  }
  // More tiles than slots (cannot happen with a legal hand): keep them all, in extra slots.
  const rack = emptyRack(cols, rows)
  sorted.forEach((t, i) => { rack[i] = t.id })
  return rack
}
