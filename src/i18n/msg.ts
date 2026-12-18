// Pure message encoding, shared by the engine, the room and the Worker (no DOM here).
// The game stores messages (log lines, errors, names) as language-neutral codes like
// "~log.draw~{"p":"~you"}" and the UI turns them into text in the player's own language.
// Plain strings (player names, saves from older builds) pass through unchanged.

export type Params = Record<string, string | number>

export const msg = (key: string, params?: Params): string => (params ? `~${key}~${JSON.stringify(params)}` : `~${key}`)

/** The local human's name: shown as "You" / "Tu". */
export const YOU = msg('you')

export function parseMsg(s: string): { key: string; params?: Params } | null {
  if (!s.startsWith('~')) return null
  const i = s.indexOf('~', 1)
  if (i < 0) return { key: s.slice(1) }
  try { return { key: s.slice(1, i), params: JSON.parse(s.slice(i + 1)) } } catch { return { key: s.slice(1, i) } }
}
