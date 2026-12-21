import { msg as code } from '../i18n/msg'
import { describe, expect, it } from 'vitest'
import { Room, newRoom } from './room'
import { maskFor } from '../engine/view'

const joined = () => {
  const room = new Room(newRoom('ABCD', 7))
  const a = room.join('Ana') as { seat: number; token: string }
  const b = room.join('Bob') as { seat: number; token: string }
  return { room, a, b }
}

describe('room', () => {
  it('seats players and reclaims a seat by token', () => {
    const { room, a, b } = joined()
    expect([a.seat, b.seat]).toEqual([0, 1])
    expect(room.join('Other', b.token)).toEqual({ seat: 1, token: b.token })
    expect(room.data.seats).toHaveLength(2)
  })

  it('only the host can start, and needs two players', () => {
    const room = new Room(newRoom('X', 1))
    room.join('Ana')
    expect(room.handle(0, { type: 'start' })).toBe(code('on.needTwo'))
    room.join('Bob')
    expect(room.handle(1, { type: 'start' })).toMatch(/host/)
    expect(room.handle(0, { type: 'start' })).toBeNull()
    expect(room.join('Late')).toEqual({ error: code('on.started') })
  })

  it('never leaks other hands, the stock or the seed', () => {
    const { room } = joined()
    room.handle(0, { type: 'start' })
    const real = room.data.game!
    const view = maskFor(real, 1)
    expect(view.seed).toBe(0)
    expect(view.players[1].hand).toEqual(real.players[1].hand)
    expect(view.players[0].hand).toHaveLength(real.players[0].hand.length)
    const json = JSON.stringify(view)
    for (const t of [...real.players[0].hand, ...real.stock]) {
      if (t.num !== null) expect(json).not.toContain(`"id":${t.id},"color":"${t.color}"`)
    }
    expect(view.stock).toHaveLength(real.stock.length)
  })

  it('rejects moves out of turn and applies in-turn ones', () => {
    const { room } = joined()
    room.handle(0, { type: 'start' })
    const g = room.data.game!
    const other = (g.current + 1) % 2
    expect(room.handle(other, { type: 'move', move: { type: 'draw' } })).toBe(code('err.notTurn'))
    const tile = g.players[g.current].hand[0].id
    expect(room.handle(g.current, { type: 'move', move: { type: 'discard', tile } })).toBeNull()
    expect(room.data.game!.current).toBe(other)
  })

  it('lets a player take back a discard they cannot use, and nothing else', () => {
    const { room } = joined()
    room.handle(0, { type: 'start' })
    const first = room.data.game!.current
    const second = (first + 1) % 2
    room.handle(first, { type: 'move', move: { type: 'discard', tile: room.data.game!.players[first].hand[0].id } })
    expect(room.viewFor(second, [true, true])).toMatchObject({ canUndo: false })
    const before = room.data.game!
    expect(room.handle(second, { type: 'move', move: { type: 'takeDiscard' } })).toBeNull()
    // The house rule still holds: the taken tile must be used before discarding.
    expect(room.handle(second, { type: 'move', move: { type: 'discard', tile: before.players[second].hand[0].id } })).toBe(code('err.mustUse'))
    expect(room.viewFor(second, [true, true])).toMatchObject({ canUndo: true })
    expect(room.viewFor(first, [true, true])).toMatchObject({ canUndo: false })
    expect(JSON.stringify(room.viewFor(first, [true, true]))).not.toContain('"undo"')
    expect(room.handle(first, { type: 'undo' })).toBe(code('err.notTurn'))
    expect(room.handle(second, { type: 'undo' })).toBeNull()
    expect(room.data.game).toEqual(before)
    // A stock draw shows a hidden tile, so it is final.
    room.handle(second, { type: 'move', move: { type: 'draw' } })
    expect(room.handle(second, { type: 'undo' })).toBe(code('on.notNow'))
  })

  it('bots play to the end of a round', () => {
    const room = new Room(newRoom('B', 3))
    room.join('Ana')
    room.handle(0, { type: 'addBot' })
    room.handle(0, { type: 'start' })
    let n = 0
    // Ana (human) stalls only if it is her turn; make her discard so bots keep going.
    while (room.data.game!.phase !== 'roundOver' && n++ < 3000) {
      const g = room.data.game!
      if (room.botToAct()) room.botStep()
      else if (g.phase === 'draw') room.handle(g.current, { type: 'move', move: { type: 'draw' } })
      else room.handle(g.current, { type: 'move', move: { type: 'discard', tile: g.players[g.current].hand[0].id } })
    }
    expect(room.data.game!.phase).toBe('roundOver')
    expect(room.data.history).toHaveLength(1)
  })
})
