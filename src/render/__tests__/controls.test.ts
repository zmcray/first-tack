import { describe, expect, it } from 'vitest'
import { createSimulator, type Controls } from '../../sim'
import {
  createControls,
  shouldIgnoreKey,
  stepControlInput,
  type ControlInputState,
  type ControlRates,
} from '../controls'
import { createSeededSimulator } from '../seedSimulator'

const DT = 1 / 60

const RATES: ControlRates = {
  rudderResponsePerSec: 6,
  sheetTrimPerSec: 1,
}
const CENTERED: Controls = { rudder: 0, mainSheet: 0.5, jibSheet: 0.5 }
const keys = (...codes: string[]): Set<string> => new Set(codes)
const state = (controls: Controls = CENTERED, rudderVelocity = 0): ControlInputState => ({
  controls,
  rudderVelocity,
})

describe('stepControlInput — canonical control state', () => {
  it('maps starboard and port bindings into the damped rudder target', () => {
    expect(stepControlInput(state(), keys('ArrowRight'), 0.25, RATES).controls.rudder).toBeGreaterThan(0)
    expect(stepControlInput(state(), keys('ArrowLeft'), 0.25, RATES).controls.rudder).toBeLessThan(0)
    expect(stepControlInput(state(), keys('ArrowLeft'), 0.25, RATES).controls.rudder).toBeLessThan(0)
  })

  it('treats both steer keys as the same centered target as neither key', () => {
    const moving = state({ ...CENTERED, rudder: 0.5 }, 0.2)
    const both = stepControlInput(moving, keys('ArrowLeft', 'ArrowRight'), 0.1, RATES)
    const neither = stepControlInput(moving, keys(), 0.1, RATES)
    expect(both).toEqual(neither)
  })

  it('is a state-preserving no-op for invalid or first-frame dt', () => {
    const start = state({ rudder: 0.4, mainSheet: 0.3, jibSheet: 0.7 }, 0.2)
    expect(stepControlInput(start, keys('ArrowRight'), 0, RATES)).toBe(start)
    expect(stepControlInput(start, keys('ArrowRight'), NaN, RATES)).toBe(start)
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

describe('stepControlInput — sheets (locked together for now)', () => {
  it('trims BOTH sheets in toward 1 from the main key', () => {
    const next = stepControlInput(state(), keys('KeyW'), 0.25, RATES).controls
    expect(next.mainSheet).toBeCloseTo(0.75, 12)
    expect(next.jibSheet).toBeCloseTo(0.75, 12) // jib follows the main
  })

  it('eases BOTH sheets toward 0 from the main key', () => {
    const next = stepControlInput(state(), keys('KeyS'), 0.25, RATES).controls
    expect(next.mainSheet).toBeCloseTo(0.25, 12)
    expect(next.jibSheet).toBeCloseTo(0.25, 12)
  })

  it('a JIB key drives both sails together too (sheets are locked, not independent)', () => {
    const next = stepControlInput(state(), keys('KeyE'), 0.25, RATES).controls // jib-in
    expect(next.jibSheet).toBeCloseTo(0.75, 12)
    expect(next.mainSheet).toBeCloseTo(0.75, 12) // main follows now — no longer untouched
  })

  it('keeps the two sheets equal step after step (lockstep, no drift)', () => {
    let next = state()
    for (let i = 0; i < 5; i++) next = stepControlInput(next, keys('KeyW'), 0.1, RATES)
    expect(next.controls.mainSheet).toBeCloseTo(next.controls.jibSheet, 12)
    expect(next.controls.mainSheet).toBeGreaterThan(0.5)
  })

  it('clamps the locked sheets to [0, 1]', () => {
    const hi = stepControlInput(
      state({ rudder: 0, mainSheet: 0.9, jibSheet: 0.9 }),
      keys('KeyW'),
      0.5,
      RATES,
    ).controls
    expect(hi.mainSheet).toBe(1)
    expect(hi.jibSheet).toBe(1)
  })

  it('cancels when in + ease are held across the pair (e.g. W + Q): no net trim', () => {
    const next = stepControlInput(state(), keys('KeyW', 'KeyQ'), 0.25, RATES).controls
    expect(next.mainSheet).toBe(0.5)
    expect(next.jibSheet).toBe(0.5)
  })

  it('does NOT auto-center sheets and never snaps an idle frame (no key → unchanged)', () => {
    const next = stepControlInput(
      state({ ...CENTERED, mainSheet: 0.3, jibSheet: 0.7 }),
      keys(),
      0.5,
      RATES,
    ).controls
    expect(next.mainSheet).toBe(0.3)
    expect(next.jibSheet).toBe(0.7) // untouched, not snapped to the main
  })
})

describe('stepControlInput — framerate independence', () => {
  it('one full stateful step equals two half steps for a held key', () => {
    const oneStep = stepControlInput(state(), keys('ArrowRight'), 0.2, RATES)
    let twoSteps = stepControlInput(state(), keys('ArrowRight'), 0.1, RATES)
    twoSteps = stepControlInput(twoSteps, keys('ArrowRight'), 0.1, RATES)
    expect(twoSteps.controls.rudder).toBeCloseTo(oneStep.controls.rudder, 12)
    expect(twoSteps.rudderVelocity).toBeCloseTo(oneStep.rudderVelocity, 12)
  })
})

describe('createControls — handle (drives a real sim via setControls)', () => {
  it('loads the rudder progressively instead of jumping to a constant slew rate', () => {
    const sim = createSimulator()
    const controls = createControls(sim)
    controls.press('ArrowRight')

    controls.update(DT)
    const firstDelta = sim.controls.rudder
    controls.update(DT)
    const secondDelta = sim.controls.rudder - firstDelta

    expect(firstDelta).toBeGreaterThan(0)
    expect(secondDelta).toBeGreaterThan(firstDelta)
  })

  it('preserves rudder velocity through release, then eases it back smoothly', () => {
    const sim = createSimulator()
    const controls = createControls(sim)
    controls.press('ArrowRight')

    let previous = sim.controls.rudder
    let heldDelta = 0
    for (let i = 0; i < 6; i++) {
      controls.update(DT)
      heldDelta = sim.controls.rudder - previous
      previous = sim.controls.rudder
    }

    controls.release('ArrowRight')
    controls.update(DT)
    const releaseDelta = sim.controls.rudder - previous

    // A hand/tiller has velocity: release first unloads that velocity instead
    // of changing from +slew to -slew in one frame.
    expect(releaseDelta).toBeGreaterThan(0)
    expect(releaseDelta).toBeLessThan(heldDelta)
  })

  it('decelerates through a helm reversal instead of flipping velocity in one frame', () => {
    const sim = createSimulator()
    const controls = createControls(sim)
    controls.press('ArrowRight')
    for (let i = 0; i < 6; i++) controls.update(DT)
    const before = sim.controls.rudder

    controls.release('ArrowRight')
    controls.press('ArrowLeft')
    controls.update(DT)

    expect(sim.controls.rudder).toBeGreaterThan(before)
  })

  it('produces the same stateful rudder motion at 30 Hz and 60 Hz', () => {
    const run = (dt: number): number => {
      const sim = createSimulator()
      const controls = createControls(sim)
      controls.press('ArrowRight')
      for (let t = 0; t < 0.5 - 1e-9; t += dt) controls.update(dt)
      controls.release('ArrowRight')
      controls.press('ArrowLeft')
      for (let t = 0; t < 0.5 - 1e-9; t += dt) controls.update(dt)
      return sim.controls.rudder
    }

    expect(run(1 / 30)).toBeCloseTo(run(1 / 60), 6)
  })

  it('holding starboard steers the sim to starboard; releasing auto-centers to exactly 0', () => {
    const sim = createSimulator()
    const controls = createControls(sim)
    controls.press('ArrowRight')
    for (let i = 0; i < 10; i++) controls.update(DT)
    expect(sim.controls.rudder).toBeGreaterThan(0)

    controls.release('ArrowRight')
    for (let i = 0; i < 240; i++) controls.update(DT) // ~4s: the eased helm takes longer to settle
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
    controls.press('ArrowRight')
    controls.update(DT)
    expect(sim.controls.rudder).toBe(0)
  })

  it('clear() drops held keys so the next update only auto-centers', () => {
    const sim = createSimulator({ controls: { rudder: 0.5 } })
    const controls = createControls(sim)
    controls.press('ArrowRight')
    controls.clear()
    controls.update(DT)
    expect(sim.controls.rudder).toBeLessThan(0.5) // eased toward 0, not slewed up
  })

  it('press then release of the same key leaves no residual steering', () => {
    const sim = createSimulator()
    const controls = createControls(sim)
    controls.press('ArrowLeft')
    controls.release('ArrowLeft')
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
    controls.press('ArrowRight')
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
    controls.press('ArrowRight')
    for (let i = 0; i < 60; i++) {
      controls.update(DT)
      sim.stepN(1)
    }
    expect(sim.state.heading).toBeGreaterThan(h0)
  })
})
