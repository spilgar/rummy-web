import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Tile } from '../engine/tiles'
import { faceValue, tileLabel } from '../engine/tiles'
import { tr } from '../i18n'
import { type Rack as RackSlots, moveTile } from './rackLogic'
import { TileView } from './TileView'
import { TAP_RADIUS, TOUCH_LIFT, buzz, dropTargetAt, lockPage, moveGhost, overRack, threshold } from './drag'

/** A finished group on the rack: its tiles, where it starts and what it is worth. */
export interface RackMeld { ids: number[]; row: number; col: number; value: number }

interface Props {
  rack: RackSlots
  tiles: Map<number, Tile>
  selected: number[]
  /** Finished runs and sets on the rack. Each stands on a green ledge that shows its points. */
  melds: RackMeld[]
  /** A tile to point out (the discard you must still use). */
  highlightId?: number | null
  /** Clicking a tile selects it (only while you can act). Dragging always works. */
  canSelect: boolean
  /** Slots per row. */
  cols: number
  onChange: (next: RackSlots) => void
  onToggle: (id: number) => void
  /** Called while a tile is dragged (x, y = where the tile floats) and with null when it ends. */
  onDrag?: (d: { ids: number[]; x: number; y: number; w: number; h: number; touch: boolean; target: string | null } | null) => void
  /** A tile (or the selected tiles) was dropped on a zone outside the rack: "discard", "meld:3", "table". */
  onDropOut?: (target: string, ids: number[]) => void
}

/** `ids` are the tiles that fade on the rack: the dragged one, or a whole meld held by its ledge. */
interface DragState { ids: number[]; over: number | null }

/** The ghost of a long meld shows only its first tiles, so keep it within reach of the pointer. */
const MELD_GRAB_REACH = 1.5

/** A board of slots. Drag tiles anywhere; drag the ledge under a finished run or set to take all of it. */
export function RackBoard({ rack, tiles, selected, melds, highlightId, canSelect, cols, onChange, onToggle, onDrag, onDropOut }: Props) {
  const [drag, setDrag] = useState<DragState | null>(null)
  const boardRef = useRef<HTMLDivElement>(null)
  const latest = useRef({ rack, cols, onChange, onToggle, canSelect, selected, onDrag, onDropOut })
  latest.current = { rack, cols, onChange, onToggle, canSelect, selected, onDrag, onDropOut }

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
          { duration: landed ? 90 : 140, easing: 'cubic-bezier(.2,.8,.25,1)' },
        )
      }
    })
    prevPos.current = next
    dropFrom.current.clear()
  })

  /** The slot nearest the pointer, or null when the pointer is well away from the board. */
  // Slot centres are measured once per drag (not on every move) and shifted by the board's scroll.
  const slotCache = useRef<{ cx: number; cy: number; slot: number }[]>([])
  const cacheScroll = useRef({ left: 0, top: 0, w: 48 })
  const measureSlots = () => {
    const board = boardRef.current
    if (!board) return
    cacheScroll.current = { left: board.scrollLeft, top: board.scrollTop, w: 48 }
    slotCache.current = Array.from(board.querySelectorAll<HTMLElement>('[data-slot]'), (el) => {
      const r = el.getBoundingClientRect()
      cacheScroll.current.w = r.width
      return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, slot: Number(el.dataset.slot) }
    })
  }
  const nearestSlot = (x: number, y: number): number | null => {
    const board = boardRef.current
    if (!board) return null
    const dx = cacheScroll.current.left - board.scrollLeft
    const dy = cacheScroll.current.top - board.scrollTop
    let best: number | null = null
    let bestD = Infinity
    for (const c of slotCache.current) {
      const d = Math.hypot(x - (c.cx + dx), y - (c.cy + dy))
      if (d < bestD) { bestD = d; best = c.slot }
    }
    return bestD <= cacheScroll.current.w * 1.6 ? best : null
  }

  /** Scroll the board while the finger sits near an edge. Returns true while it is still scrolling. */
  const autoScroll = (x: number): boolean => {
    const board = boardRef.current
    if (!board) return false
    const r = board.getBoundingClientRect()
    const before = board.scrollLeft
    if (x < r.left + 36) board.scrollLeft -= 14
    else if (x > r.right - 36) board.scrollLeft += 14
    return board.scrollLeft !== before
  }

  /**
   * Start dragging the tile in slot `from`. A press without movement selects it instead.
   * With `meld` the press was on that meld's ledge: the whole meld is dragged, and it can only go to the table.
   */
  const begin = (e: ReactPointerEvent, id: number, from: number, meld?: RackMeld) => {
    if (e.button !== 0 || !e.isPrimary) return
    e.preventDefault() // no text selection or callout while dragging
    const pid = e.pointerId
    const capEl = e.currentTarget as HTMLElement
    try { capEl.setPointerCapture(pid) } catch { /* not capturable */ }
    const touch = e.pointerType !== 'mouse'
    const box = (nodes.current.get(id) ?? capEl).getBoundingClientRect() // the ghost matches the tile's size
    const lift = touch ? TOUCH_LIFT : 0
    const th = threshold(e)
    const sx = e.clientX
    const sy = e.clientY
    // Dragging one of several selected tiles takes them all to the table.
    const sel = latest.current.selected
    const ids = meld ? meld.ids : sel.includes(id) && sel.length > 1 ? sel : [id]
    const faded = meld ? meld.ids : [id]
    // The tile keeps the spot where it was grabbed (no jump to the finger), then rises by `lift` over ~120 ms.
    let ox = box.left + box.width / 2 - sx
    if (meld) {
      const strip = capEl.getBoundingClientRect()
      const reach = box.width * MELD_GRAB_REACH
      ox = Math.max(-reach, Math.min(reach, strip.left + strip.width / 2 - sx))
    }
    const oy = box.top + box.height / 2 - sy
    let t0 = 0
    const curLift = () => lift * (1 - (1 - Math.min(1, (performance.now() - t0) / 120)) ** 3)
    let ex = sx + ox
    let ey = sy + oy // where the tile floats; this is the point that aims
    let moved = false
    let far = false // the finger left the tap circle at some point: a real drag
    let over: number | null = null
    let target: string | null = null

    let raf = 0
    let px = sx
    let py = sy
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return
      px = ev.clientX; py = ev.clientY
      if (Math.hypot(px - sx, py - sy) >= TAP_RADIUS) far = true
      if (!moved && Math.hypot(px - sx, py - sy) < th) return
      if (!moved) { document.body.style.cursor = 'grabbing'; lockPage(true); buzz(10); measureSlots(); t0 = performance.now() }
      moved = true
      ex = px + ox
      ey = py + oy - curLift()
      moveGhost(ex, ey) // the ghost follows the finger immediately, at pointer rate
      if (!raf) raf = requestAnimationFrame(work) // hit-testing and state: once per frame
    }
    const work = () => {
      raf = 0
      ey = py + oy - curLift()
      moveGhost(ex, ey)
      const scrolling = autoScroll(ex)
      if (scrolling || performance.now() - t0 < 120) raf = requestAnimationFrame(work)
      // A generous strip above the rack counts as the rack, so a slightly high release while rearranging never discards.
      // Melds win over the strip, so the lowest melds stay droppable when the table fills up.
      const hit = dropTargetAt(ex, ey)
      const inRack = overRack(ex, ey, 6) || (overRack(ex, ey, 6, 64) && !hit?.startsWith('meld:'))
      const nextOver = inRack && !meld ? nearestSlot(ex, ey) : null
      // A meld held by its ledge goes down as its own meld, also when released over one already on the table.
      const nextTarget = inRack ? null : meld && hit ? 'table' : hit
      if (nextOver !== over || nextTarget !== target) buzz(4)
      over = nextOver
      target = nextTarget
      setDrag((d) => (d && d.ids === faded && d.over === over ? d : { ids: faded, over }))
      latest.current.onDrag?.({ ids, x: ex, y: ey, w: box.width, h: box.height, touch, target })
    }
    const finish = (cancelled: boolean) => {
      if (raf) { cancelAnimationFrame(raf); raf = 0 }
      if (moved && !cancelled) { ey = py + oy - curLift(); work(); if (raf) { cancelAnimationFrame(raf); raf = 0 } } // settle on the final position
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('resize', abort)
      window.removeEventListener('orientationchange', abort)
      try { capEl.releasePointerCapture(pid) } catch { /* already released */ }
      document.body.style.cursor = ''
      if (moved) lockPage(false)
      latest.current.onDrag?.(null)
      // The finger never left the tap circle: a tap, even if the tile had started to lift.
      if (!far) {
        if (!cancelled && latest.current.canSelect) latest.current.onToggle(id)
        setDrag(null)
        return
      }
      if (!cancelled) {
        if (over !== null) {
          const next = moveTile(latest.current.rack, from, over, latest.current.cols)
          if (next !== latest.current.rack) {
            dropFrom.current.set(id, { x: ex, y: ey })
            latest.current.onChange(next)
          }
        } else if (target) latest.current.onDropOut?.(target, ids)
      }
      setDrag(null)
    }
    const up = (ev: PointerEvent) => { if (ev.pointerId === pid) finish(false) }
    const cancel = (ev: PointerEvent) => { if (ev.pointerId === pid) finish(true) }
    const abort = () => finish(true) // the layout changed under the finger
    window.addEventListener('resize', abort)
    window.addEventListener('orientationchange', abort)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
  }

  const rows = Math.ceil(rack.length / cols)
  const validIds = new Set(melds.flatMap((m) => m.ids))
  /** The ledge overlaps the feet of the tiles a little, so a tap there still selects the tile above it. */
  const beginMeld = (e: ReactPointerEvent, m: RackMeld) => {
    const r = e.currentTarget.getBoundingClientRect()
    const i = Math.max(0, Math.min(m.ids.length - 1, Math.floor(((e.clientX - r.left) / r.width) * m.ids.length)))
    begin(e, m.ids[i], m.row * cols + m.col + i, m)
  }

  return (
    <div className="rack-wrap">
      <div className="rack" data-testid="rack" ref={boardRef} style={{ '--cols': cols, '--rows': rows } as React.CSSProperties}>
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
                      className={'rack-tile' + (drag?.ids.includes(t.id) ? ' dragging' : '') + (validIds.has(t.id) ? ' valid' : '') + (highlightId === t.id ? ' owed' : '')}
                      ref={(el) => { if (el) nodes.current.set(t.id, el); else nodes.current.delete(t.id) }}
                      onPointerDown={(e) => begin(e, t.id, slot)}
                      onContextMenu={(e) => e.preventDefault()}
                      data-testid={`rack-tile-${t.id}`}
                    >
                      <TileView tile={t} selected={selected.includes(t.id)} onClick={() => {}} title={`${tr(tileLabel(t))} (${faceValue(t)})`} />
                    </div>
                  )}
                </div>
              )
            })}
            {melds.filter((m) => m.row === r).map((m) => (
              <div key={m.ids[0]} className={'ledge' + (drag?.ids === m.ids ? ' dragging' : '')} style={{ gridColumn: `${m.col + 1} / span ${m.ids.length}`, '--n': m.ids.length } as React.CSSProperties}>
                <i className="ledge-line" />
                <b className="ledge-pts">{m.value}</b>
                <span className="ledge-grip" data-testid={`ledge-${m.ids[0]}`} onPointerDown={(e) => beginMeld(e, m)} onContextMenu={(e) => e.preventDefault()} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
