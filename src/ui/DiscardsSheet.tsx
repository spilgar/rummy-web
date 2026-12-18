import { useEffect, useMemo, useRef } from 'react'
import type { GameState } from '../engine/game'
import { arrange, arrangeTiles, pinned } from '../engine/melds'
import type { Tile } from '../engine/tiles'
import { t } from '../i18n'
import { TileView } from './TileView'

type Player = GameState['players'][number]

/** Rack tile pairs that make a run or set together with `tile` (at most `max`). */
export function mates(tile: Tile, hand: Tile[], max = 4): Tile[][] {
  const out: Tile[][] = []
  for (let i = 0; i < hand.length && out.length < max; i++)
    for (let j = i + 1; j < hand.length && out.length < max; j++)
      if (arrangeTiles([tile, hand[i], hand[j]])) out.push([hand[i], hand[j]])
  return out
}

interface Props {
  game: GameState
  me: Player
  canDraw: boolean
  canTakeAt: (i: number) => boolean
  pickIdx: number | null
  setPickIdx: (i: number | null) => void
  onClose: () => void
  onTake: (i: number) => void
}

/** Every discard, big enough to read and tap. Tap one to see what it would give you, then take it. */
export function DiscardsSheet({ game, me, canDraw, canTakeAt, pickIdx, setPickIdx, onClose, onTake }: Props) {
  const pile = game.discard
  const picked = pickIdx !== null ? pile[pickIdx] : null
  const hints = useMemo(() => {
    if (!picked) return null
    const melds = me.opened ? game.melds.filter((m) => !!arrange([...pinned(m.slots), { tile: picked }], m.kind)) : []
    return { melds, mates: mates(picked, me.hand) }
  }, [picked, me, game.melds])
  const gridRef = useRef<HTMLDivElement>(null)
  // Open at the newest discards, and keep the picked tile in view when the hints below take space.
  useEffect(() => { const g = gridRef.current; if (g) g.scrollTop = g.scrollHeight }, [])
  useEffect(() => {
    const g = gridRef.current
    const el = pickIdx !== null ? g?.children[pickIdx] : null
    if (g && el) el.scrollIntoView({ block: 'nearest' })
  }, [pickIdx, hints])
  const can = pickIdx !== null && canTakeAt(pickIdx)
  const n = pickIdx !== null ? pile.length - pickIdx : 0
  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog discards-sheet" onClick={(e) => e.stopPropagation()}>
        <h2>{t('discardsTitle', { n: pile.length })}</h2>
        <div className="discards-grid" ref={gridRef}>
          {pile.map((tile, i) => {
            const ok = canTakeAt(i)
            const above = pickIdx !== null && i >= pickIdx
            return (
              <TileView
                key={tile.id}
                tile={tile}
                onClick={() => setPickIdx(pickIdx === i ? null : i)}
                selected={i === pickIdx}
                className={(canDraw && !ok ? 'dim ' : '') + (above ? 'above ' : '') + (i === 0 ? 'first' : '')}
                title={i === 0 ? t('discardsFirst') : undefined}
              />
            )
          })}
        </div>
        <div className="discards-info">
          {!picked && <span className="muted-dark">{t('discardsPick')}</span>}
          {picked && hints && (
            <>
              {pickIdx === 0 && pile.length > 1 && <div>{t('discardsFirst')}</div>}
              {hints.melds.length > 0 && (
                <div className="hint-row"><b>{t('discardsExtends')}</b>
                  {hints.melds.map((m) => <span key={m.id} className="hint-meld">{m.slots.map((s) => <TileView key={s.tile.id} tile={s.tile} small onClick={() => {}} />)}</span>)}
                </div>
              )}
              {hints.mates.length > 0 && (
                <div className="hint-row"><b>{t('discardsMelds')}</b>
                  {hints.mates.map((p, k) => <span key={k} className="hint-meld"><TileView tile={picked} small onClick={() => {}} className="above" />{p.map((x) => <TileView key={x.id} tile={x} small onClick={() => {}} />)}</span>)}
                </div>
              )}
              {!hints.melds.length && !hints.mates.length && <div>{t('discardsNothing')}</div>}
            </>
          )}
        </div>
        <div className="dialog-actions">
          {picked && <button className="primary" disabled={!can} onClick={() => onTake(pickIdx!)}>{n > 1 ? t('discardsTakeN', { n }) : t('discardsTake1')}</button>}
          <button onClick={onClose}>{t('close')}</button>
        </div>
      </div>
    </div>
  )
}
