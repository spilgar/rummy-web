/** Points a match is played to. -1 = no limit (rounds go on until the players stop); 0 = one round (old saves only). */
export const NO_LIMIT = -1
export const DEFAULT_TARGET = 500
export const MIN_TARGET = 50
export const MAX_TARGET = 9999
export const PRESET_TARGETS = [500, 1000, NO_LIMIT]

/** Accepts the presets, any custom number in range, and 0 so that rooms and saves from older builds keep working. */
export const validTarget = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && (n === NO_LIMIT || n === 0 || (n >= MIN_TARGET && n <= MAX_TARGET))
