// Messages between the browser and the room server (JSON over a WebSocket).

import type { GameState, Move, RuleConfig } from '../engine/game'
import type { BotLevel } from '../engine/bot'

export interface LobbySeat { name: string; isBot: boolean; connected: boolean }

export type ClientMsg =
  | { type: 'join'; name: string; token?: string } // token = secret from a previous visit; reclaims your seat
  | { type: 'addBot' }
  | { type: 'removeSeat'; seat: number } // host only, lobby only
  | { type: 'settings'; target: number; level: BotLevel; rules?: Partial<RuleConfig> } // host only, lobby only
  | { type: 'start' } // host only
  | { type: 'move'; move: Move }
  | { type: 'undo' } // take back your last move this turn (not a draw or a discard)
  | { type: 'nextRound' } // host only, after a round ends
  | { type: 'newGame' } // host only, back to the lobby

export type ServerMsg =
  | { type: 'welcome'; token: string; seat: number; code: string }
  | {
      type: 'state'
      seat: number
      host: number
      lobby: LobbySeat[]
      started: boolean
      target: number
      level: BotLevel
      history: number[][]
      game: GameState | null // masked for this seat
      canUndo?: boolean // absent from servers older than the client
    }
  | { type: 'error'; message: string }
