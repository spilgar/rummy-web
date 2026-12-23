// One Durable Object = one room. It owns the authoritative game, so hidden
// hands never leave this file. Uses WebSocket hibernation: the object can be
// evicted between messages, so all state is persisted to storage.

import { DurableObject } from 'cloudflare:workers'
import { msg } from '../../src/i18n/msg'
import { Room, newRoom, type RoomData } from '../../src/online/room'
import type { ClientMsg } from '../../src/online/protocol'

const BOT_DELAY_MS = 900

export class RoomDO extends DurableObject {
  private room: Room | null = null

  private async load(code: string): Promise<Room> {
    if (!this.room) {
      const data = await this.ctx.storage.get<RoomData>('room')
      this.room = new Room(data ?? newRoom(code, Math.floor(Math.random() * 1e9)))
    }
    return this.room
  }

  private async save() {
    await this.ctx.storage.put('room', this.room!.data)
  }

  async fetch(req: Request): Promise<Response> {
    const code = new URL(req.url).pathname.split('/').pop()!
    await this.load(code)
    const pair = new WebSocketPair()
    this.ctx.acceptWebSocket(pair[1])
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  /** The seat a socket belongs to right now. Seats can shift when someone is removed, so we keep the token, not the index. */
  private seatFor(ws: WebSocket): number {
    const a = ws.deserializeAttachment() as { token: string } | null
    return a ? this.room!.seatOf(a.token) : -1
  }

  /** Seats that currently have an open socket. */
  private connected(except?: WebSocket): boolean[] {
    const out: boolean[] = []
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue
      const seat = this.seatFor(ws)
      if (seat >= 0) out[seat] = true
    }
    return out
  }

  /** Send every connected player their own view. */
  private broadcast(except?: WebSocket) {
    const room = this.room!
    const conn = this.connected(except)
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue
      const a = ws.deserializeAttachment() as { token: string } | null
      if (!a) continue
      const seat = room.seatOf(a.token)
      if (seat < 0) { // removed by the host
        ws.send(JSON.stringify({ type: 'error', message: msg('on.removed') }))
        ws.serializeAttachment(null)
        ws.close(4000, 'removed')
        continue
      }
      ws.send(JSON.stringify(room.viewFor(seat, conn)))
    }
  }

  private async afterChange() {
    await this.save()
    this.broadcast()
    if (this.room!.botToAct()) await this.ctx.storage.setAlarm(Date.now() + BOT_DELAY_MS)
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const room = await this.load('')
    let msg: ClientMsg
    try { msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)) } catch { return }
    const fail = (message: string) => ws.send(JSON.stringify({ type: 'error', message }))
    const att = this.seatFor(ws)

    if (msg.type === 'join') {
      const r = room.join(String(msg.name ?? ''), typeof msg.token === 'string' ? msg.token : undefined)
      if ('error' in r) return fail(r.error)
      ws.serializeAttachment({ token: r.token })
      ws.send(JSON.stringify({ type: 'welcome', token: r.token, seat: r.seat, code: room.data.code }))
      return this.afterChange()
    }
    if (att < 0) return fail(msg('on.joinFirst'))
    const err = room.handle(att, msg)
    if (err) return fail(err)
    return this.afterChange()
  }

  async webSocketClose(ws: WebSocket) {
    ws.close()
    if (this.room) this.broadcast(ws)
  }

  async alarm() {
    const room = await this.load('')
    if (!room.botToAct()) return
    room.botStep()
    await this.afterChange()
  }
}
