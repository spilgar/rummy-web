// Tiny WebAudio sound effects (no asset files). Muted state is remembered.
const KEY = 'rummy45:sound'
let ctx: AudioContext | null = null

export const soundOn = () => { try { return localStorage.getItem(KEY) !== 'off' } catch { return true } }
export const setSoundOn = (on: boolean) => { try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch { /* ignore */ } }

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', vol = 0.12) {
  if (!ctx) return
  const o = ctx.createOscillator(), g = ctx.createGain()
  o.type = type; o.frequency.value = freq
  const t = ctx.currentTime + start
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g).connect(ctx.destination)
  o.start(t); o.stop(t + dur + 0.02)
}

export type Sfx = 'draw' | 'discard' | 'meld' | 'open' | 'win' | 'lose' | 'turn'

export function sfx(kind: Sfx) {
  if (!soundOn()) return
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    ctx ??= new AC()
    if (ctx.state === 'suspended') void ctx.resume()
    switch (kind) {
      case 'draw': tone(520, 0, 0.07, 'triangle', 0.08); break
      case 'discard': tone(300, 0, 0.09, 'square', 0.05); break
      case 'meld': tone(660, 0, 0.1, 'triangle'); tone(880, 0.07, 0.12, 'triangle'); break
      case 'open': [523, 659, 784].forEach((f, i) => tone(f, i * 0.08, 0.16, 'triangle')); break
      case 'turn': tone(700, 0, 0.06, 'sine', 0.06); break
      case 'win': [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.3, 'triangle', 0.14)); break
      case 'lose': [392, 330, 262].forEach((f, i) => tone(f, i * 0.16, 0.3, 'sine', 0.1)); break
    }
  } catch { /* audio blocked: stay silent */ }
}
