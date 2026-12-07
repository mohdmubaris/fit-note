import { describe, expect, it } from 'vitest'
import { SEED_EXERCISES } from '../src/db/seed/exercises'
import { animFor } from '../src/db/seed/exerciseAnim'
import { at, G, LEN, mix, resolve, type Joints, type Pt } from '../src/logic/figure'

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])
const finite = (j: Joints) => Object.values(j).every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))

describe('exercise animations', () => {
  it('every built-in exercise has one, with a cue for each position', () => {
    const missing = SEED_EXERCISES.filter((e) => !animFor(e.id)).map((e) => e.name)
    expect(missing).toEqual([])
    for (const e of SEED_EXERCISES) {
      const s = animFor(e.id)!
      expect(s.frames.length, e.name).toBeGreaterThanOrEqual(2)
      expect(s.cues.length, e.name).toBe(s.frames.length)
      expect(s.cues.every((c) => c.length > 3 && c.length <= 48), e.name).toBe(true)
    }
  })

  it('never produces a broken figure, at rest or part-way through a move', () => {
    for (const e of SEED_EXERCISES) {
      const s = animFor(e.id)!
      const total = s.dur * (s.mode === 'cycle' ? s.frames.length : 2 * (s.frames.length - 1))
      for (let k = 0; k < 40; k++) {
        const pos = at((total * k) / 40, { frames: s.frames.length, mode: s.mode, dur: s.dur, hold: s.hold })
        const j = resolve(mix(s.frames[pos.i], s.frames[pos.j], pos.u, s.view, s.mode === 'cycle'), s.view)
        expect(finite(j), e.name).toBe(true)
        // bones keep their length (limbs only ever shorten when pointed at the viewer)
        expect(dist(j.s1, j.el), e.name).toBeLessThanOrEqual(LEN.ua + 0.01)
        expect(dist(j.kn, j.an), e.name).toBeLessThanOrEqual(LEN.sh + 0.01)
        if (s.view !== 'top') expect(dist(j.hip, j.sh), e.name).toBeCloseTo(LEN.torso, 3)
      }
    }
  })

  it('keeps side-view figures above the floor', () => {
    for (const e of SEED_EXERCISES) {
      const s = animFor(e.id)!
      if (s.view !== 'side' || s.rot) continue
      for (const f of s.frames) {
        const j = resolve(f, 'side')
        for (const p of [j.an, j.an2, j.kn, j.kn2, j.hip, j.wr, j.el]) expect(p[1], e.name).toBeLessThanOrEqual(G + 5)
      }
    }
  })
})

describe('figure timing', () => {
  it('plays there and back, pausing at each end', () => {
    const tm = { frames: 2, mode: 'pp' as const, dur: 1000, hold: 0.2 }
    expect(at(0, tm)).toMatchObject({ i: 0, j: 1, u: 0 })
    expect(at(900, tm)).toMatchObject({ i: 0, j: 1, u: 1 })
    expect(at(1000, tm)).toMatchObject({ i: 1, j: 0, u: 0 })
    expect(at(2000, tm)).toMatchObject({ i: 0, j: 1, u: 0 })
  })
  it('loops round in cycle mode', () => {
    const tm = { frames: 4, mode: 'cycle' as const, dur: 100, hold: 0 }
    expect(at(350, tm)).toMatchObject({ i: 3, j: 0, wrap: true })
    expect(at(400, tm)).toMatchObject({ i: 0, j: 1 })
  })
})
