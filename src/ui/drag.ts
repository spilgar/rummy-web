// Shared bits for dragging tiles between the rack, the table and the piles.
// Pointer events cover mouse, touch and pen with one code path.

/** How far above a finger the dragged tile floats, so the finger never hides it. */
export const TOUCH_LIFT = 26
/** Fingers wobble more than mice: the tile is picked up visibly after this many pixels, but it only counts as a drag once the finger passes TAP_RADIUS. */
export const threshold = (e: { pointerType: string }) => (e.pointerType === 'mouse' ? 4 : 3)
/** A press that never travels this far is a tap, however much it wobbled (the finger alone decides). */
export const TAP_RADIUS = 10

// Drop zones and the rack are measured once when a drag starts (cacheZones) and tested with plain
// arithmetic on every frame, instead of hit-testing the DOM (elementsFromPoint is slow on iOS).
interface Zone { name: string; l: number; t: number; r: number; b: number }
let zones: Zone[] | null = null
let rackBox: { l: number; t: number; r: number; b: number } | null = null
export function cacheZones() {
  zones = Array.from(document.querySelectorAll<HTMLElement>('[data-drop]'), (el) => {
    const r = el.getBoundingClientRect()
    return { name: el.dataset.drop!, l: r.left, t: r.top, r: r.right, b: r.bottom }
  })
  const rr = document.querySelector('.rack-wrap')?.getBoundingClientRect()
  rackBox = rr ? { l: rr.left, t: rr.top, r: rr.right, b: rr.bottom } : null
}
export function clearZones() { zones = null; rackBox = null }

/** The nearest drop zone under a point. Zones carry data-drop="discard" | "meld:3" | "table". */
export function dropTargetAt(x: number, y: number): string | null {
  if (!zones) cacheZones()
  let best: Zone | null = null
  let bestArea = Infinity
  for (const z of zones!) {
    if (x < z.l || x > z.r || y < z.t || y > z.b) continue
    const area = (z.r - z.l) * (z.b - z.t)
    if (area <= bestArea) { best = z; bestArea = area } // the smallest zone is the innermost
  }
  return best ? best.name : null
}

/** Is the point on (or just above) the rack? Used to drop a drawn tile or a taken discard. */
export function overRack(x: number, y: number, margin = 30, topMargin = margin): boolean {
  if (!rackBox) cacheZones()
  const r = rackBox
  if (!r) return false
  return x >= r.l - margin && x <= r.r + margin && y >= r.t - topMargin && y <= r.b + margin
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
  if (on) cacheZones(); else clearZones()
  document.body.classList.toggle('dragging-tile', on)
}

/**
 * Track one pointer from press to release. onMove runs once the pointer has moved past the
 * threshold; onEnd always runs exactly once (moved=false means it was a plain tap).
 */
export function trackPointer(
  e: { clientX: number; clientY: number; pointerType: string; pointerId?: number; isPrimary?: boolean; currentTarget?: EventTarget | null },
  o: {
    onMove: (x: number, y: number) => void
    onEnd: (x: number, y: number, moved: boolean, cancelled: boolean) => void
  },
) {
  if (e.isPrimary === false) return
  const sx = e.clientX, sy = e.clientY, th = threshold(e)
  const pid = e.pointerId
  const capEl = e.currentTarget as Element | null
  try { if (pid !== undefined) capEl?.setPointerCapture?.(pid) } catch { /* element may be gone */ }
  let x = sx, y = sy, moved = false, far = false, raf = 0
  const flush = () => { raf = 0; o.onMove(x, y) }
  const move = (ev: PointerEvent) => {
    if (pid !== undefined && ev.pointerId !== pid) return
    x = ev.clientX; y = ev.clientY
    const dist = Math.hypot(x - sx, y - sy)
    if (dist >= TAP_RADIUS) far = true
    if (!moved && dist < th) return
    if (!moved) lockPage(true)
    moved = true
    if (!raf) raf = requestAnimationFrame(flush) // at most one update per frame
  }
  const end = (cancelled: boolean) => {
    if (raf) { cancelAnimationFrame(raf); raf = 0; if (moved && !cancelled) o.onMove(x, y) } // last position counts
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('resize', abort)
    window.removeEventListener('orientationchange', abort)
    try { if (pid !== undefined) capEl?.releasePointerCapture?.(pid) } catch { /* already released */ }
    if (moved) lockPage(false)
    o.onEnd(x, y, far, cancelled)
  }
  const up = (ev: PointerEvent) => { if (pid === undefined || ev.pointerId === pid) end(false) }
  const cancel = (ev: PointerEvent) => { if (pid === undefined || ev.pointerId === pid) end(true) }
  const abort = () => end(true) // the layout changed under the finger
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('resize', abort)
  window.addEventListener('orientationchange', abort)
}
