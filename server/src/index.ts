// Entry point: route /room/CODE (a WebSocket) to that room's Durable Object.
// A room is created the first time someone connects to its code.

import { RoomDO } from './room-do'
export { RoomDO }

export interface Env { ROOMS: DurableObjectNamespace }

const ALLOWED_ORIGINS = [/^https:\/\/spilgar\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+):\d+$/]

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    const m = url.pathname.match(/^\/room\/([A-Z0-9]{4,8})$/)
    if (!m) return new Response('Rummy 45 server', { status: 200 })
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 })
    const origin = req.headers.get('Origin') ?? ''
    if (origin && !ALLOWED_ORIGINS.some((re) => re.test(origin))) return new Response('Origin not allowed', { status: 403 })
    const stub = env.ROOMS.get(env.ROOMS.idFromName(m[1]))
    return stub.fetch(req)
  },
}
