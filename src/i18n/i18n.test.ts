import { describe, expect, it } from 'vitest'
import { newGame, applyMove } from '../engine/game'
import { YOU, msg, setLang, t, tr } from '.'

describe('i18n', () => {
  it('translates stored messages and keeps plain names', () => {
    setLang('en')
    expect(tr(msg('err.notTurn'))).toBe('Not your turn.')
    expect(tr('Ana')).toBe('Ana')
    setLang('ro')
    expect(tr(msg('err.notTurn'))).toBe('Nu e rândul tău.')
    expect(t('playTo.n', { n: 100 })).toBe('100 de puncte')
  })
  it('conjugates log lines for the local player and for others', () => {
    const g = newGame([{ name: YOU, isBot: false }, { name: 'Ana', isBot: false }], 7)
    const first = g.current
    const tile = g.players[first].hand[0]
    const r = applyMove(g, first, { type: 'discard', tile: tile.id })
    if (!r.ok) throw new Error('move failed')
    setLang('ro')
    const line = tr(r.state.log.at(-1)!)
    expect(line).toMatch(first === 0 ? /^Arunci / : /^Ana aruncă /)
    setLang('en')
    expect(tr(r.state.log.at(-1)!)).toMatch(first === 0 ? /^You discard / : /^Ana discards /)
  })
  it('every Romanian key exists in English and vice versa (typed) and has the same placeholders', async () => {
    const en = (await import('./en')).default as Record<string, string>
    const ro = (await import('./ro')).default as Record<string, string>
    const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((k) => !k.startsWith('kind')).sort().join(',')
    expect(Object.keys(ro).sort()).toEqual(Object.keys(en).sort())
    for (const k of Object.keys(en)) expect(ph(ro[k]), k).toBe(ph(en[k]))
  })
})
