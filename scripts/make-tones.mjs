// Generates Fit Note's notification tones (original, synthesized — no third-party audio).
// Writes the same WAV files for the website (preview + in-app), Android (res/raw) and iPhone (app bundle).
//   node scripts/make-tones.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const RATE = 44100

/** a note: frequency (Hz), start (s), length (s), volume, decay speed, harmonics, pitch slide */
function render(notes, total) {
  const n = Math.round(total * RATE)
  const buf = new Float32Array(n)
  for (const { f, t = 0, len, vol = 0.5, decay = 6, harm = [1], slide = 0 } of notes) {
    const s0 = Math.round(t * RATE)
    const ln = Math.round(len * RATE)
    for (let i = 0; i < ln && s0 + i < n; i++) {
      const x = i / RATE
      const attack = Math.min(1, x / 0.005)
      const env = attack * Math.exp(-decay * x)
      const fr = f * (1 + slide * x)
      let v = 0
      harm.forEach((h, k) => (v += Math.sin(2 * Math.PI * fr * (k + 1) * x) * h))
      buf[s0 + i] += v * env * vol
    }
  }
  // gentle limiter
  let peak = 0
  for (const v of buf) peak = Math.max(peak, Math.abs(v))
  const g = peak > 0.95 ? 0.95 / peak : 1
  return buf.map((v) => v * g)
}

function wav(samples) {
  const data = Buffer.alloc(samples.length * 2)
  samples.forEach((v, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2))
  const h = Buffer.alloc(44)
  h.write('RIFF', 0)
  h.writeUInt32LE(36 + data.length, 4)
  h.write('WAVE', 8)
  h.write('fmt ', 12)
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20) // PCM
  h.writeUInt16LE(1, 22) // mono
  h.writeUInt32LE(RATE, 24)
  h.writeUInt32LE(RATE * 2, 28)
  h.writeUInt16LE(2, 32)
  h.writeUInt16LE(16, 34)
  h.write('data', 36)
  h.writeUInt32LE(data.length, 40)
  return Buffer.concat([h, data])
}

const bell = [1, 0.5, 0.25, 0.12]
// File names are lower_snake_case (an Android res/raw rule) and match `toneFile()` in src/platform/notify.ts.
export const TONES = {
  fn_soft: render([{ f: 523, len: 0.6, decay: 5, harm: [1, 0.15], vol: 0.45 }, { f: 784, t: 0.12, len: 0.6, decay: 5, harm: [1, 0.15], vol: 0.35 }], 0.8),
  fn_chime: render([{ f: 784, len: 0.7, decay: 5, harm: bell }, { f: 988, t: 0.14, len: 0.7, decay: 5, harm: bell }, { f: 1175, t: 0.28, len: 0.9, decay: 4, harm: bell }], 1.2),
  fn_bell: render([{ f: 660, len: 1.6, decay: 2.5, harm: [1, 0.6, 0.35, 0.2, 0.1] }, { f: 1320, len: 1.2, decay: 3.5, harm: [1, 0.3], vol: 0.2 }], 1.7),
  fn_drop: render([{ f: 1400, len: 0.18, decay: 18, slide: -2.2, harm: [1, 0.2] }, { f: 900, t: 0.12, len: 0.25, decay: 14, slide: -1.2, harm: [1, 0.15], vol: 0.35 }], 0.45),
  fn_pop: render([{ f: 620, len: 0.12, decay: 22, slide: 3, harm: [1, 0.3] }], 0.18),
  fn_coin: render([{ f: 1318, len: 0.25, decay: 14, harm: bell }, { f: 1976, t: 0.09, len: 0.5, decay: 8, harm: bell }], 0.65),
  fn_cash: render(
    [
      { f: 2093, len: 0.12, decay: 30, harm: [1, 0.7, 0.4], vol: 0.35 },
      { f: 2637, t: 0.06, len: 0.12, decay: 30, harm: [1, 0.7], vol: 0.35 },
      { f: 1568, t: 0.18, len: 0.8, decay: 5, harm: bell, vol: 0.55 },
      { f: 2349, t: 0.2, len: 0.8, decay: 5, harm: bell, vol: 0.4 },
    ],
    1.05,
  ),
  fn_alert: render([{ f: 1047, len: 0.16, decay: 6, harm: [1, 0.3, 0.2] }, { f: 1047, t: 0.22, len: 0.16, decay: 6, harm: [1, 0.3, 0.2] }, { f: 1397, t: 0.44, len: 0.4, decay: 5, harm: [1, 0.3, 0.2] }], 0.9),
  fn_silent: new Float32Array(Math.round(0.1 * RATE)),
}

const outs = ['public/tones', 'android/app/src/main/res/raw', 'ios/App/App/tones'].map((d) => join(ROOT, d))
for (const dir of outs) mkdirSync(dir, { recursive: true })
for (const [name, s] of Object.entries(TONES)) {
  const file = wav(s)
  for (const dir of outs) writeFileSync(join(dir, `${name}.wav`), file)
  console.log(name, (file.length / 1024).toFixed(0) + ' KB')
}
