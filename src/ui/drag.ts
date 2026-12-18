// Shared bits for dragging tiles between the rack, the table and the piles.
// Pointer events cover mouse, touch and pen with one code path.

/** How far above a finger the dragged tile floats, so the finger never hides it. */
export const TOUCH_LIFT = 46
/** Fingers wobble more than mice: a press only becomes a drag after this many pixels. */
export const threshold = (e: { pointerType: string }) => (e.pointerType === 'mouse' ? 5 : 9)

/** The nearest drop zone under a point. Zones carry data-drop="discard" | "meld:3" | "table". */
export function dropTargetAt(x: number, y: number): string | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const z = (el as HTMLElement).dataset?.drop
    if (z) return z
  }
  return null
}

/** Is the point on (or just above) the rack? Used to drop a drawn tile or a taken discard. */
export function overRack(x: number, y: number, margin = 30): boolean {
  const el = document.querySelector('.rack-wrap')
  if (!el) return false
  const r = el.getBoundingClientRect()
  return x >= r.left - margin && x <= r.right + margin && y >= r.top - margin && y <= r.bottom + margin
}

/** A short buzz where the browser supports it (Android; iOS Safari has no vibration API). */
export function buzz(ms = 8) {
  try { navigator.vibrate?.(ms) } catch { /* not supported */ }
}

/** Where the floating ghost is. Moved imperatively (transform) so a drag never re-renders React per move. */
export const ghostPos = { x: 0, y: 0 }
export const ghostTransform = (x: number, y: number) => `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) rotate(-3deg)`
export function moveGhost(x: number, y: number) {
  ghostPos.x = x; ghostPos.y = y
  const el = document.querySelector<HTMLElement>('.drag-ghost')
  if (el) el.style.transform = ghostTransform(x, y)
}

/** While a drag is on: no page scroll, no text selection, no callouts. */
export function lockPage(on: boolean) {
  document.body.classList.toggle('dragging-tile', on)
}

/**
 * Track one pointer from press to release. onMove runs once the pointer has moved past the
 * threshold; onEnd always runs exactly once (moved=false means it was a plain tap).
 */
export function trackPointer(
  e: { clientX: number; clientY: number; pointerType: string },
  o: {
    onMove: (x: number, y: number) => void
    onEnd: (x: number, y: number, moved: boolean, cancelled: boolean) => void
  },
) {
  const sx = e.clientX, sy = e.clientY, th = threshold(e)
  let x = sx, y = sy, moved = false, raf = 0
  const flush = () => { raf = 0; o.onMove(x, y) }
  const move = (ev: PointerEvent) => {
    x = ev.clientX; y = ev.clientY
    if (!moved && Math.hypot(x - sx, y - sy) < th) return
    if (!moved) lockPage(true)
    moved = true
    if (!raf) raf = requestAnimationFrame(flush) // at most one update per frame
  }
  const end = (cancelled: boolean) => {
    if (raf) { cancelAnimationFrame(raf); raf = 0 }
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    if (moved) lockPage(false)
    o.onEnd(x, y, moved, cancelled)
  }
  const up = () => end(false)
  const cancel = () => end(true)
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
}
