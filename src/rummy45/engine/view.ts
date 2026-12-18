// What one player is allowed to see. The server keeps the full GameState; each
// client only ever receives maskFor(state, seat). Same shape as GameState so the
// UI can render it unchanged, but other hands and the stock are face-down
// placeholders and the shuffle seed is gone (it would reveal the stock order).

import type { Tile } from './tiles'
import type { GameState } from './game'

const hidden = (id: number): Tile => ({ id, color: null, num: null })

export function maskFor(state: GameState, seat: number): GameState {
  const over = state.phase === 'roundOver' // hands are shown when the round ends
  return {
    ...state,
    seed: 0,
    stock: state.stock.map((_, i) => hidden(-1 - i)),
    players: state.players.map((p, i) => ({
      ...p,
      hand: i === seat || over ? p.hand : p.hand.map((_, k) => hidden(-1000 * (i + 1) - k)),
    })),
  }
}
