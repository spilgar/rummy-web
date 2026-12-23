// The rack: a board of slots the player arranges tiles on. Pure functions, so the
// drag-and-drop component only has to call them. Empty slots act as gaps, and
// each run of neighbouring tiles in a row is a "group" (a meld candidate).

import { COLORS, type Tile, isJoker } from '../engine/tiles'

/**
 * Landscape and desktop: 2 rows of 14 slots. A phone in portrait: 3 rows of 10 (wider tiles than 14,
 * and 30 slots leave plenty of room for gaps between the groups of a 15-tile hand).
 */
export const COLS = 10
export const WIDE_COLS = 14
export const ROWS = 2
export const TALL_ROWS = 3

/** Tile ids by slot, or null for an empty slot. Slot i sits in row floor(i / COLS). */
export type Rack = (number | null)[]

export const emptyRack = (cols = COLS, rows = ROWS): Rack => Array<number | null>(cols * rows).fill(null)

/** Is this group of tiles a finished run or set? The rack logic only knows ids, so the caller decides. */
export type IsMeld = (ids: number[]) => boolean
const noMelds: IsMeld = () => false

/** Free slots where a tile would touch a finished group and so break it. */
function besideMelds(rack: Rack, cols: number, isMeld: IsMeld): Set<number> {
  const out = new Set<number>()
  for (const g of groupsOf(rack, cols)) {
    if (g.ids.length < 3 || !isMeld(g.ids)) continue
    const start = g.row * cols + g.col
    if (g.col > 0) out.add(start - 1)
    if (g.col + g.ids.length < cols) out.add(start + g.ids.length)
  }
  return out
}

/** First run of `len` free slots in one row that touches no other tile, or -1. */
function findRoom(rack: Rack, cols: number, len: number): number {
  const free = (row: number, col: number) => col < 0 || col >= cols || (rack[row * cols + col] ?? null) === null
  for (let row = 0; row < Math.ceil(rack.length / cols); row++)
    for (let col = 0; col + len <= cols; col++) {
      let ok = true
      for (let c = col - 1; ok && c <= col + len; c++) ok = free(row, c)
      if (ok) return row * cols + col
    }
  return -1
}

/**
 * Re-lay a rack for a different board without breaking up or joining the player's groups. Groups that
 * still fit stay where they are; the others move, whole, to a free spot with a gap around them.
 * When that is impossible: a board that only loses a row keeps it (the rack comes back unchanged);
 * a new column count packs loose tiles together, and adds a row if even that is not enough.
 */
export function reflowRack(rack: Rack, fromCols: number, toCols: number, toRows = ROWS, isMeld: IsMeld = noMelds): Rack {
  if (fromCols === toCols && rack.length === toCols * toRows) return rack
  // A group longer than the new row has to be cut.
  const groups = groupsOf(rack, fromCols).flatMap((g) => {
    if (g.ids.length <= toCols) return [g]
    const parts: Group[] = []
    for (let i = 0; i < g.ids.length; i += toCols) parts.push({ ids: g.ids.slice(i, i + toCols), row: g.row, col: i ? toCols : g.col })
    return parts
  })
  const put = (r: Rack, slot: number, ids: number[]) => ids.forEach((id, i) => { r[slot + i] = id })
  const place = (r: Rack, list: Group[]) => list.every((g) => {
    const slot = findRoom(r, toCols, g.ids.length)
    if (slot >= 0) put(r, slot, g.ids)
    return slot >= 0
  })

  const inPlace = emptyRack(toCols, toRows)
  const stays = (g: Group) => g.row < toRows && g.col + g.ids.length <= toCols
  for (const g of groups) if (stays(g)) put(inPlace, g.row * toCols + g.col, g.ids)
  if (place(inPlace, groups.filter((g) => !stays(g)))) return inPlace
  if (fromCols === toCols) return rack

  const packed = emptyRack(toCols, toRows)
  if (place(packed, groups)) return packed

  const melds = groups.filter((g) => g.ids.length >= 3 && isMeld(g.ids))
  const loose = groups.filter((g) => !melds.includes(g)).flatMap((g) => g.ids)
  for (let rows = toRows; ; rows++) {
    const next = emptyRack(toCols, rows)
    if (!place(next, melds)) continue
    const taken = besideMelds(next, toCols, isMeld)
    const free = next.flatMap((id, i) => (id === null && !taken.has(i) ? [i] : []))
    if (free.length < loose.length) continue
    loose.forEach((id, i) => { next[free[i]] = id })
    return next
  }
}

/**
 * Make the rack match the hand: tiles that left the hand are removed, new tiles go to the first free
 * slot after the last tile (or any free slot if that is full), leaving a gap after a finished group so
 * a drawn tile never breaks it. Tiles already on the rack never move.
 */
export function syncRack(rack: Rack, handIds: number[], cols = COLS, isMeld: IsMeld = noMelds): Rack {
  const inHand = new Set(handIds)
  const next = rack.map((id) => (id !== null && inHand.has(id) ? id : null))
  const placed = new Set(next.filter((id): id is number => id !== null))
  let last = -1
  next.forEach((id, i) => { if (id !== null) last = i })
  for (const id of handIds) {
    if (placed.has(id)) continue
    const beside = besideMelds(next, cols, isMeld)
    let slot = next.findIndex((v, i) => i > last && v === null && !beside.has(i))
    if (slot < 0) slot = next.findIndex((v, i) => v === null && !beside.has(i))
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

export interface ReadyGroup { ids: number[]; value: number; run: boolean }

/**
 * Which finished groups can go down together: as many tiles as possible while keeping `keep` in hand
 * and reaching `minValue` (with a run, if needed). Prefers a choice that uses the tile you must play.
 */
export function pickGroups(groups: ReadyGroup[], o: { handSize: number; keep: number; minValue: number; needsRun: boolean; mustUse: number | null }): ReadyGroup[] {
  let best: ReadyGroup[] = []
  let bestScore = 0
  for (let mask = 1; mask < 1 << groups.length; mask++) {
    const pick = groups.filter((_, i) => mask & (1 << i))
    const ids = pick.flatMap((g) => g.ids)
    const value = pick.reduce((n, g) => n + g.value, 0)
    if (o.handSize - ids.length < o.keep || value < o.minValue || (o.needsRun && !pick.some((g) => g.run))) continue
    const score = ids.length * 1000 + value + (o.mustUse !== null && ids.includes(o.mustUse) ? 1e6 : 0)
    if (score > bestScore) { best = pick; bestScore = score }
  }
  return best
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
