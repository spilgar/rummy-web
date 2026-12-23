// Tiny WebAudio sound effects (no asset files). Muted state is remembered.
// iOS only lets audio start after a tap, so the first touch anywhere unlocks it (see unlockAudio).
const KEY = 'rummy45:sound'
let ctx: AudioContext | null = null
let noise: AudioBuffer | null = null

export const soundOn = () => { try { return localStorage.getItem(KEY) !== 'off' } catch { return true } }
export const setSoundOn = (on: boolean) => { try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch { /* ignore */ } }

function audio(): AudioContext | null {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return null
    ctx ??= new AC()
    if (ctx.state !== 'running') void ctx.resume()
    return ctx
  } catch { return null }
}

/** Call from a touch/click handler: wakes the audio engine so later sounds (your turn) can play. */
export function unlockAudio() { audio() }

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

/** A short filtered noise burst: the "clack" of a tile on the table. */
function clack(start: number, vol: number, freq: number) {
  if (!ctx) return
  if (!noise) {
    noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.06), ctx.sampleRate)
    const d = noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2
  }
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain()
  src.buffer = noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2
  const t = ctx.currentTime + start
  g.gain.setValueAtTime(vol, t)
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07)
  src.connect(f).connect(g).connect(ctx.destination)
  src.start(t)
}

export type Sfx = 'tick' | 'place' | 'draw' | 'discard' | 'meld' | 'open' | 'win' | 'lose' | 'turn' | 'close'

export function sfx(kind: Sfx) {
  if (!soundOn()) return
  if (!audio()) return
  try {
    switch (kind) {
      case 'tick': clack(0, 0.18, 2600); break // selecting a tile: very quiet
      case 'place': clack(0, 0.3, 1800); break // dropping a tile on the rack
      case 'draw': clack(0, 0.28, 2200); tone(520, 0, 0.05, 'triangle', 0.04); break
      case 'discard': clack(0, 0.5, 1400); tone(240, 0, 0.08, 'sine', 0.06); break
      case 'meld': clack(0, 0.4, 1700); clack(0.07, 0.3, 2100); tone(660, 0.05, 0.1, 'triangle', 0.07); break
      case 'open': [523, 659, 784].forEach((f, i) => tone(f, i * 0.08, 0.16, 'triangle')); break
      case 'turn': tone(880, 0, 0.12, 'sine', 0.1); tone(1175, 0.11, 0.2, 'sine', 0.1); break // two-note chime
      case 'close': // someone closes: rising fanfare
        ;[523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.1, i === 6 ? 0.6 : 0.2, 'triangle', 0.14))
        ;[262, 392].forEach((f) => tone(f, 0, 0.9, 'sine', 0.06))
        break
      case 'win': [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.3, 'triangle', 0.14)); break
      case 'lose': [392, 330, 262].forEach((f, i) => tone(f, i * 0.16, 0.3, 'sine', 0.1)); break
    }
  } catch { /* audio blocked: stay silent */ }
}
