import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Tile } from '../engine/tiles'
import { faceValue, tileLabel } from '../engine/tiles'
import { type Rack as RackSlots, moveTile } from './rackLogic'
import { TileView } from './TileView'

interface Props {
  rack: RackSlots
  tiles: Map<number, Tile>
  selected: number[]
  /** Tiles that are part of a valid run or set on the rack; they get a green edge. */
  validIds: Set<number>
  /** Clicking a tile selects it (only while you can act). Dragging always works. */
  canSelect: boolean
  /** Slots per row. */
  cols: number
  onChange: (next: RackSlots) => void
  onToggle: (id: number) => void
}

interface DragState { id: number; x: number; y: number; over: number | null }

const DRAG_THRESHOLD = 5

/** A two-row board of slots. Drag tiles anywhere; tiles in a valid run or set show a green edge. */
export function RackBoard({ rack, tiles, selected, validIds, canSelect, cols, onChange, onToggle }: Props) {
  const [drag, setDrag] = useState<DragState | null>(null)
  const boardRef = useRef<HTMLDivElement>(null)
  const latest = useRef({ rack, cols, onChange, onToggle, canSelect })
  latest.current = { rack, cols, onChange, onToggle, canSelect }

  // Slide tiles to their new place after a move (FLIP). Positions are measured inside the
  // scrolling board, so scrolling never looks like movement.
  const nodes = useRef(new Map<number, HTMLElement>())
  const prevPos = useRef(new Map<number, { x: number; y: number }>())
  const dropFrom = useRef(new Map<number, { x: number; y: number }>())
  useLayoutEffect(() => {
    const board = boardRef.current
    if (!board) return
    const box = board.getBoundingClientRect()
    const next = new Map<number, { x: number; y: number }>()
    nodes.current.forEach((el, id) => {
      const r = el.getBoundingClientRect()
      const pos = { x: r.left - box.left + board.scrollLeft, y: r.top - box.top + board.scrollTop }
      next.set(id, pos)
      const landed = dropFrom.current.get(id)
      const old = prevPos.current.get(id)
      let dx = 0
      let dy = 0
      if (landed) {
        // The tile you dropped glides in from where the pointer let go.
        dx = landed.x - (r.left + r.width / 2)
        dy = landed.y - (r.top + r.height / 2)
      } else if (old) {
        dx = old.x - pos.x
        dy = old.y - pos.y
      }
      if (dx || dy) {
        el.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
          { duration: landed ? 140 : 170, easing: 'cubic-bezier(.2,.8,.25,1)' },
        )
      }
    })
    prevPos.current = next
    dropFrom.current.clear()
  })

  /** The slot nearest the pointer, or null when the pointer is well away from the board. */
  const nearestSlot = (x: number, y: number): number | null => {
    const board = boardRef.current
    if (!board) return null
    let best: number | null = null
    let bestD = Infinity
    let slotW = 48
    board.querySelectorAll<HTMLElement>('[data-slot]').forEach((el) => {
      const r = el.getBoundingClientRect()
      slotW = r.width
      const d = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2))
      if (d < bestD) { bestD = d; best = Number(el.dataset.slot) }
    })
    return bestD <= slotW * 1.6 ? best : null
  }

  const autoScroll = (x: number) => {
    const board = boardRef.current
    if (!board) return
    const r = board.getBoundingClientRect()
    if (x < r.left + 36) board.scrollLeft -= 14
    else if (x > r.right - 36) board.scrollLeft += 14
  }

  /** Start dragging the tile in slot `from`. A press without movement selects it instead. */
  const begin = (e: ReactPointerEvent, id: number, from: number) => {
    if (e.button !== 0) return
    e.preventDefault() // no text selection while dragging
    const sx = e.clientX
    const sy = e.clientY
    let px = sx
    let py = sy
    let moved = false
    let over: number | null = null

    const move = (ev: PointerEvent) => {
      px = ev.clientX
      py = ev.clientY
      if (!moved && Math.hypot(px - sx, py - sy) < DRAG_THRESHOLD) return
      if (!moved) document.body.style.cursor = 'grabbing'
      moved = true
      autoScroll(px)
      over = nearestSlot(px, py)
      setDrag({ id, x: px, y: py, over })
    }
    const finish = (cancelled: boolean) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      document.body.style.cursor = ''
      if (!moved) {
        if (!cancelled && latest.current.canSelect) latest.current.onToggle(id)
        return
      }
      if (!cancelled && over !== null) {
        const next = moveTile(latest.current.rack, from, over, latest.current.cols)
        if (next !== latest.current.rack) {
          dropFrom.current.set(id, { x: px, y: py })
          latest.current.onChange(next)
        }
      }
      setDrag(null)
    }
    const up = () => finish(false)
    const cancel = () => finish(true)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
  }

  // Show the rows in use plus one spare (always 2 with the standard 2 x 12 board).
  let lastRow = 0
  rack.forEach((id, i) => { if (id !== null) lastRow = Math.max(lastRow, Math.floor(i / cols)) })
  const rows = Math.min(Math.ceil(rack.length / cols), Math.max(2, lastRow + 2))
  const dragTile = drag ? tiles.get(drag.id) : undefined

  return (
    <div className="rack-wrap">
      <div className="rack" data-testid="rack" ref={boardRef} style={{ '--cols': cols } as React.CSSProperties}>
        {Array.from({ length: rows }, (_, r) => (
          <div className="rack-row" key={r} style={{ gridTemplateColumns: `repeat(${cols}, var(--slot-w))` }}>
            {Array.from({ length: cols }, (_, c) => {
              const slot = r * cols + c
              const id = rack[slot] ?? null
              const t = id === null ? undefined : tiles.get(id)
              return (
                <div key={slot} className={'slot' + (t ? ' filled' : '') + (drag?.over === slot ? ' over' : '')} data-slot={slot}>
                  {t && (
                    <div
                      className={'rack-tile' + (drag?.id === t.id ? ' dragging' : '') + (validIds.has(t.id) ? ' valid' : '')}
                      ref={(el) => { if (el) nodes.current.set(t.id, el); else nodes.current.delete(t.id) }}
                      onPointerDown={(e) => begin(e, t.id, slot)}
                      data-testid={`rack-tile-${t.id}`}
                    >
                      <TileView tile={t} selected={selected.includes(t.id)} onClick={() => {}} title={`${tileLabel(t)} (${faceValue(t)})`} />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        ))}
        {drag && dragTile && (
          <div className="drag-ghost" style={{ left: drag.x, top: drag.y }}>
            <TileView tile={dragTile} onClick={() => {}} />
          </div>
        )}
      </div>
    </div>
  )
}
