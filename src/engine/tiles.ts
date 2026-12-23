// Tiles, values and a seeded shuffle. No game rules here, just the pieces.
import { msg } from '../i18n/msg'

export type Color = 'red' | 'yellow' | 'blue' | 'black'
export const COLORS: Color[] = ['red', 'yellow', 'blue', 'black']

/** A joker has color and num set to null. */
export interface Tile {
  id: number
  color: Color | null
  num: number | null
}

export const isJoker = (t: Tile) => t.num === null

/** 106 tiles: 1-13 in four colours, two of each, plus 2 jokers. */
export function makeTiles(jokers = 2): Tile[] {
  const tiles: Tile[] = []
  let id = 0
  for (let copy = 0; copy < 2; copy++)
    for (const color of COLORS)
      for (let num = 1; num <= 13; num++) tiles.push({ id: id++, color, num })
  for (let j = 0; j < jokers; j++) tiles.push({ id: id++, color: null, num: null })
  return tiles
}

/** Face value once a player has opened: 1 = 25, 2-9 = 5, 10-13 = 10, joker = 50. */
export function faceValue(t: Tile): number {
  if (t.num === null) return 50
  if (t.num === 1) return 25
  return t.num >= 10 ? 10 : 5
}

/** Small deterministic RNG (mulberry32) so a deal can be replayed from its seed. */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffle<T>(items: T[], seed: number): T[] {
  const out = items.slice()
  const rand = rng(seed)
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/** A language-neutral label (see i18n/msg); the UI turns it into text with tr(). */
export function tileLabel(t: Tile): string {
  return t.num === null ? msg('joker') : msg('tile', { color: msg(`color.${t.color}`), num: t.num })
}
