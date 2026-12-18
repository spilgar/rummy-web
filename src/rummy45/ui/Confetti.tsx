import { useMemo } from 'react'

const COLORS = ['#d3302a', '#d98a00', '#1f5fbf', '#ffd34e', '#7b2fb5', '#2e9e6a']

/** A burst of falling confetti for a won game. Pure CSS, no timers. */
export function Confetti() {
  const bits = useMemo(() => Array.from({ length: 36 }, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 0.8, dur: 1.8 + Math.random() * 1.4,
    color: COLORS[i % COLORS.length], rot: Math.floor(Math.random() * 360),
  })), [])
  return (
    <div className="confetti" aria-hidden="true">
      {bits.map((b, i) => (
        <i key={i} style={{ left: `${b.left}%`, background: b.color, animationDelay: `${b.delay}s`, animationDuration: `${b.dur}s`, transform: `rotate(${b.rot}deg)` }} />
      ))}
    </div>
  )
}
