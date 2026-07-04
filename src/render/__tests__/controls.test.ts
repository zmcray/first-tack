import { describe, expect, it } from 'vitest'
import { createSimulator, type Controls } from '../../sim'
import { applyControlInput, createControls, shouldIgnoreKey, type ControlRates } from '../controls'
import { createSeededSimulator } from '../seedSimulator'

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

  it('is a no-op at dt=0 (the loop\'s first frame): controls unchanged', () => {
    const start: Controls = { rudder: 0.4, mainSheet: 0.3, jibSheet: 0.7 }
    expect(applyControlInput(start, keys('KeyD'), 0, RATES)).toEqual(start)
    expect(applyControlInput(start, keys(), 0, RATES)).toEqual(start)
  })
})

describe('shouldIgnoreKey', () => {
  const ev = (o: Partial<{ repeat: boolean; metaKey: boolean; ctrlKey: boolean; altKey: boolean }>) => ({
    repeat: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    ...o,
  })
  it('accepts a plain key press', () => {
    expect(shouldIgnoreKey(ev({}))).toBe(false)
  })
  it('ignores OS key-repeat', () => {
    expect(shouldIgnoreKey(ev({ repeat: true }))).toBe(true)
  })
  it('ignores modifier combos (so Cmd-R / Cmd-Tab don\'t steer)', () => {
    expect(shouldIgnoreKey(ev({ metaKey: true }))).toBe(true)
    expect(shouldIgnoreKey(ev({ ctrlKey: true }))).toBe(true)
    expect(shouldIgnoreKey(ev({ altKey: true }))).toBe(true)
  })
})

describe('applyControlInput — sheets (locked together for now)', () => {
  it('trims BOTH sheets in toward 1 from the main key', () => {
    const next = applyControlInput(CENTERED, keys('KeyW'), 0.25, RATES)
    expect(next.mainSheet).toBeCloseTo(0.75, 12)
    expect(next.jibSheet).toBeCloseTo(0.75, 12) // jib follows the main
  })

  it('eases BOTH sheets toward 0 from the main key', () => {
    const next = applyControlInput(CENTERED, keys('KeyS'), 0.25, RATES)
    expect(next.mainSheet).toBeCloseTo(0.25, 12)
    expect(next.jibSheet).toBeCloseTo(0.25, 12)
  })

  it('a JIB key drives both sails together too (sheets are locked, not independent)', () => {
    const next = applyControlInput(CENTERED, keys('KeyE'), 0.25, RATES) // jib-in
    expect(next.jibSheet).toBeCloseTo(0.75, 12)
    expect(next.mainSheet).toBeCloseTo(0.75, 12) // main follows now — no longer untouched
  })

  it('keeps the two sheets equal step after step (lockstep, no drift)', () => {
    let c: Controls = CENTERED
    for (let i = 0; i < 5; i++) c = applyControlInput(c, keys('KeyW'), 0.1, RATES)
    expect(c.mainSheet).toBeCloseTo(c.jibSheet, 12)
    expect(c.mainSheet).toBeGreaterThan(0.5)
  })

  it('clamps the locked sheets to [0, 1]', () => {
    const hi = applyControlInput({ rudder: 0, mainSheet: 0.9, jibSheet: 0.9 }, keys('KeyW'), 0.5, RATES)
    expect(hi.mainSheet).toBe(1)
    expect(hi.jibSheet).toBe(1)
  })

  it('cancels when in + ease are held across the pair (e.g. W + Q): no net trim', () => {
    const next = applyControlInput(CENTERED, keys('KeyW', 'KeyQ'), 0.25, RATES) // main-in + jib-ease
    expect(next.mainSheet).toBe(0.5)
    expect(next.jibSheet).toBe(0.5)
  })

  it('does NOT auto-center sheets and never snaps an idle frame (no key → unchanged)', () => {
    const next = applyControlInput({ ...CENTERED, mainSheet: 0.3, jibSheet: 0.7 }, keys(), 0.5, RATES)
    expect(next.mainSheet).toBe(0.3)
    expect(next.jibSheet).toBe(0.7) // untouched, not snapped to the main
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

  it('ignores bound keys whose action is locked by the caller', () => {
    const sim = createSimulator()
    const controls = createControls(sim, { isActionUnlocked: (action) => action !== 'rudder-starboard' })
    controls.press('KeyD')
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

  it('ignores a non-finite dt (never writes a NaN control)', () => {
    const sim = createSimulator({ controls: { rudder: 0.5 } })
    const controls = createControls(sim)
    controls.press('KeyD')
    controls.update(NaN)
    controls.update(0)
    expect(sim.controls.rudder).toBe(0.5) // unchanged: bad dt skipped
  })

  it('steers the boat to starboard end-to-end when the starboard key is held (named bug class)', () => {
    // A moving boat (the seeded beam reach) so the rudder has authority; +rudder
    // must yaw the bow to starboard, i.e. heading increases from ~east toward south.
    const sim = createSeededSimulator()
    const controls = createControls(sim)
    const h0 = sim.state.heading
    controls.press('KeyD')
    for (let i = 0; i < 60; i++) {
      controls.update(DT)
      sim.stepN(1)
    }
    expect(sim.state.heading).toBeGreaterThan(h0)
  })
})
