import { describe, expect, it } from 'vitest'
import { createSimulator, type Controls } from '../../sim'
import { applyControlInput, createControls, type ControlRates } from '../controls'

const DT = 1 / 60

// Round test rates so the arithmetic is obvious: rate * dt with dt=0.5 → step 1.
const RATES: ControlRates = { rudderSlewPerSec: 2, rudderAutoCenterPerSec: 2, sheetTrimPerSec: 1 }
const CENTERED: Controls = { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 }
const keys = (...codes: string[]): Set<string> => new Set(codes)

describe('applyControlInput — rudder', () => {
  it('slews toward starboard (+) while the starboard key is held', () => {
    const next = applyControlInput(CENTERED, keys('KeyD'), 0.25, RATES) // step = 2*0.25 = 0.5
    expect(next.rudder).toBeCloseTo(0.5, 12)
  })

  it('slews toward port (-) while the port key (or ArrowLeft) is held', () => {
    expect(applyControlInput(CENTERED, keys('KeyA'), 0.25, RATES).rudder).toBeCloseTo(-0.5, 12)
    expect(applyControlInput(CENTERED, keys('ArrowLeft'), 0.25, RATES).rudder).toBeCloseTo(-0.5, 12)
  })

  it('clamps at +1 and -1', () => {
    expect(applyControlInput({ ...CENTERED, rudder: 0.9 }, keys('ArrowRight'), 0.5, RATES).rudder).toBe(1)
    expect(applyControlInput({ ...CENTERED, rudder: -0.9 }, keys('KeyA'), 0.5, RATES).rudder).toBe(-1)
  })

  it('auto-centers toward 0 when no steer key is held', () => {
    const next = applyControlInput({ ...CENTERED, rudder: 0.6 }, keys(), 0.1, RATES) // step 0.2
    expect(next.rudder).toBeCloseTo(0.4, 12)
  })

  it('settles EXACTLY at 0 without overshooting past center', () => {
    const next = applyControlInput({ ...CENTERED, rudder: 0.1 }, keys(), 0.5, RATES) // step 1 >> 0.1
    expect(Object.is(next.rudder, 0)).toBe(true) // +0, never a tiny negative
  })

  it('treats both steer keys held as no input (cancels → auto-centers)', () => {
    const both = applyControlInput({ ...CENTERED, rudder: 0.5 }, keys('KeyA', 'KeyD'), 0.1, RATES)
    const none = applyControlInput({ ...CENTERED, rudder: 0.5 }, keys(), 0.1, RATES)
    expect(both.rudder).toBeCloseTo(none.rudder, 12)
  })
})

describe('applyControlInput — sheets', () => {
  it('trims the mainsheet in toward 1 while held', () => {
    expect(applyControlInput(CENTERED, keys('KeyW'), 0.25, RATES).mainSheet).toBeCloseTo(0.75, 12)
  })

  it('eases the mainsheet toward 0 while held', () => {
    expect(applyControlInput(CENTERED, keys('KeyS'), 0.25, RATES).mainSheet).toBeCloseTo(0.25, 12)
  })

  it('clamps sheets to [0, 1]', () => {
    expect(applyControlInput({ ...CENTERED, mainSheet: 0.9 }, keys('KeyW'), 0.5, RATES).mainSheet).toBe(1)
    expect(applyControlInput({ ...CENTERED, mainSheet: 0.1 }, keys('KeyS'), 0.5, RATES).mainSheet).toBe(0)
  })

  it('trims the jib independently of the main', () => {
    const next = applyControlInput(CENTERED, keys('KeyE'), 0.25, RATES)
    expect(next.jibSheet).toBeCloseTo(0.75, 12)
    expect(next.mainSheet).toBe(0.5) // untouched
  })

  it('does NOT auto-center sheets (no key → unchanged)', () => {
    const next = applyControlInput({ ...CENTERED, mainSheet: 0.3, jibSheet: 0.7 }, keys(), 0.5, RATES)
    expect(next.mainSheet).toBe(0.3)
    expect(next.jibSheet).toBe(0.7)
  })
})

describe('applyControlInput — framerate independence', () => {
  it('one full step equals two half steps for a held key', () => {
    const oneStep = applyControlInput(CENTERED, keys('KeyD'), 0.2, RATES).rudder
    let r: Controls = CENTERED
    r = applyControlInput(r, keys('KeyD'), 0.1, RATES)
    r = applyControlInput(r, keys('KeyD'), 0.1, RATES)
    expect(r.rudder).toBeCloseTo(oneStep, 12)
  })
})

describe('createControls — handle (drives a real sim via setControls)', () => {
  it('holding starboard steers the sim to starboard; releasing auto-centers to exactly 0', () => {
    const sim = createSimulator()
    const controls = createControls(sim)
    controls.press('KeyD')
    for (let i = 0; i < 10; i++) controls.update(DT)
    expect(sim.controls.rudder).toBeGreaterThan(0)

    controls.release('KeyD')
    for (let i = 0; i < 120; i++) controls.update(DT)
    expect(sim.controls.rudder).toBe(0) // settles dead-center
  })

  it('ignores unbound keys', () => {
    const sim = createSimulator()
    const controls = createControls(sim)
    controls.press('Space')
    controls.update(DT)
    expect(sim.controls.rudder).toBe(0)
  })

  it('clear() drops held keys so the next update only auto-centers', () => {
    const sim = createSimulator({ controls: { rudder: 0.5 } })
    const controls = createControls(sim)
    controls.press('KeyD')
    controls.clear()
    controls.update(DT)
    expect(sim.controls.rudder).toBeLessThan(0.5) // eased toward 0, not slewed up
  })

  it('press then release of the same key leaves no residual steering', () => {
    const sim = createSimulator()
    const controls = createControls(sim)
    controls.press('KeyA')
    controls.release('KeyA')
    controls.update(DT)
    expect(sim.controls.rudder).toBe(0)
  })

  it('trims the mainsheet through the sim while held', () => {
    const sim = createSimulator() // mainSheet 0.5
    const controls = createControls(sim)
    controls.press('KeyW')
    for (let i = 0; i < 10; i++) controls.update(DT)
    expect(sim.controls.mainSheet).toBeGreaterThan(0.5)
  })
})
