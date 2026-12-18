// The room: all multiplayer logic, with no networking, so it is plain-testable.
// The Cloudflare Durable Object just feeds it messages and stores/restores it.

import { DEFAULT_RULES, type GameState, type Move, type RuleConfig, applyMove, deal, newGame } from '../engine/game'
import { type BotLevel, planTurn } from '../engine/bot'
import { maskFor } from '../engine/view'
import type { ClientMsg, ServerMsg } from './protocol'

export interface SeatInfo { name: string; isBot: boolean; token: string }

export interface RoomData {
  code: string
  seats: SeatInfo[]
  host: number
  started: boolean
  game: GameState | null
  rules: RuleConfig
  target: number
  level: BotLevel
  history: number[][]
  botQueue: Move[]
  seed: number
}

export const MAX_SEATS = 4
export const newRoom = (code: string, seed: number): RoomData => ({
  code, seats: [], host: 0, started: false, game: null, rules: DEFAULT_RULES,
  target: 200, level: 'normal', history: [], botQueue: [], seed,
})

const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
const clean = (s: string) => s.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 16) || 'Player'

export class Room {
  constructor(public data: RoomData) {}

  /** Seat index for a token, or -1. */
  seatOf(token: string | undefined): number {
    return token ? this.data.seats.findIndex((s) => !s.isBot && s.token === token) : -1
  }

  /** Join, or reclaim a seat with your token. Returns the seat and its token, or an error. */
  join(name: string, token?: string): { seat: number; token: string } | { error: string } {
    const d = this.data
    const existing = this.seatOf(token)
    if (existing >= 0) return { seat: existing, token: token! }
    if (d.started) return { error: 'The game has already started.' }
    if (d.seats.length >= MAX_SEATS) return { error: 'The room is full.' }
    const t = randomToken()
    d.seats.push({ name: clean(name), isBot: false, token: t })
    return { seat: d.seats.length - 1, token: t }
  }

  /** Handle one message from the player in `seat`. Returns an error string or null. */
  handle(seat: number, msg: ClientMsg): string | null {
    const d = this.data
    const isHost = seat === d.host
    switch (msg.type) {
      case 'addBot': {
        if (!isHost || d.started) return 'Only the host can do that in the lobby.'
        if (d.seats.length >= MAX_SEATS) return 'The room is full.'
        const n = d.seats.filter((s) => s.isBot).length + 1
        d.seats.push({ name: `Bot ${n}`, isBot: true, token: '' })
        return null
      }
      case 'removeSeat': {
        if (!isHost || d.started) return 'Only the host can do that in the lobby.'
        if (msg.seat === d.host || !d.seats[msg.seat]) return 'Cannot remove that seat.'
        d.seats.splice(msg.seat, 1)
        if (d.host > msg.seat) d.host--
        return null
      }
      case 'settings': {
        if (!isHost || d.started) return 'Only the host can do that in the lobby.'
        d.target = [0, 100, 200, 300].includes(msg.target) ? msg.target : d.target
        d.level = msg.level === 'easy' ? 'easy' : 'normal'
        if (msg.rules) d.rules = { ...d.rules, ...msg.rules }
        return null
      }
      case 'start': {
        if (!isHost || d.started) return 'Only the host can start.'
        if (d.seats.length < 2) return 'You need at least two players. Add a bot?'
        d.game = newGame(d.seats.map((s) => ({ name: s.name, isBot: s.isBot })), d.seed, d.rules)
        d.started = true
        d.history = []
        d.botQueue = []
        return null
      }
      case 'move': {
        if (!d.game || d.game.phase === 'roundOver') return 'No round in progress.'
        const r = applyMove(d.game, seat, msg.move)
        if (!r.ok) return r.error
        this.setGame(r.state)
        return null
      }
      case 'nextRound': {
        if (!isHost || !d.game || d.game.phase !== 'roundOver') return 'Not available now.'
        if (this.gameOver()) return 'The game is over.'
        this.setGame(deal(d.game))
        return null
      }
      case 'newGame': {
        if (!isHost) return 'Only the host can do that.'
        d.started = false; d.game = null; d.history = []; d.botQueue = []
        return null
      }
      default:
        return 'Unknown message.'
    }
  }

  private setGame(g: GameState) {
    const d = this.data
    const prev = d.game
    d.game = g
    d.botQueue = []
    if (g.phase === 'roundOver' && prev?.phase !== 'roundOver' && g.result) d.history.push(g.result.points)
  }

  gameOver(): boolean {
    const g = this.data.game
    if (!g || g.phase !== 'roundOver') return false
    const totals = g.players.map((p) => p.total)
    const top = Math.max(...totals)
    // Same rule as the UI: first to the target wins, a tie at the top plays another round.
    return (this.data.target === 0 || top >= this.data.target) && totals.filter((t) => t === top).length === 1
  }

  /** Is it a bot's turn? The server should call botStep() after a short delay. */
  botToAct(): boolean {
    const g = this.data.game
    return !!g && g.phase !== 'roundOver' && g.players[g.current].isBot
  }

  /** Play one move for the current bot. */
  botStep(): void {
    const d = this.data
    const g = d.game
    if (!g || !this.botToAct()) return
    if (!d.botQueue.length) d.botQueue = planTurn(g, g.current, d.level)
    const move = d.botQueue.shift()
    if (!move) return
    const r = applyMove(g, g.current, move)
    if (!r.ok) { d.botQueue = []; return }
    const q = d.botQueue
    this.setGame(r.state)
    d.botQueue = q
  }

  /** What a given seat is allowed to see. */
  viewFor(seat: number, connected: boolean[]): ServerMsg {
    const d = this.data
    return {
      type: 'state', seat, host: d.host, started: d.started, target: d.target, level: d.level, history: d.history,
      lobby: d.seats.map((s, i) => ({ name: s.name, isBot: s.isBot, connected: s.isBot || !!connected[i] })),
      game: d.game ? maskFor(d.game, seat) : null,
    }
  }
}
