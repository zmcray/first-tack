import type { Object3D } from 'three'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { createSimulator, toRad } from '../../../sim'
import { createProceduralSloop } from '../../boat/proceduralSloop'
import { RENDER_PARAMS } from '../../renderParams'
import { createSailTelltalesCue } from '../sailTelltales'

const collectTelltales = (rig: ReturnType<typeof createProceduralSloop>): Object3D[] => {
  const out: Object3D[] = []
  rig.root.traverse((o) => {
    if (o.name === 'telltale') out.push(o)
  })
  return out
}

const frameWithFeedback = (
  main: { luffSeverity: number; stallSeverity: number },
  jib: { luffSeverity: number; stallSeverity: number },
  apparentAngleRad = Math.PI / 3,
) => {
  const sim = createSimulator({ env: { windFromRad: Math.PI / 2, windSpeedMs: 6 } })
  sim.stepN(10)
  const base = sim.frame()
  return {
    ...base,
    apparent: { ...base.apparent, angleRad: apparentAngleRad },
    net: {
      ...base.net,
      main: { ...base.net.main, ...main },
      jib: { ...base.net.jib, ...jib },
    },
  }
}

const feedback = (luffSeverity = 0, stallSeverity = 0) => ({ luffSeverity, stallSeverity })
const tagged = (rig: ReturnType<typeof createProceduralSloop>, sail: 'main' | 'jib', side: 'port' | 'starboard') =>
  collectTelltales(rig).filter((t) => t.userData['sail'] === sail && t.userData['side'] === side)

const updateFor = (cue: ReturnType<typeof createSailTelltalesCue>, frame: ReturnType<typeof frameWithFeedback>, frames = 20) => {
  for (let i = 0; i < frames; i++) {
    cue.update(1 / 60, frame, { windSpeedMs: 6, windFromRad: Math.PI / 2 }, new Vector3())
  }
}

describe('sail telltales', () => {
  it('finds the streamers the procedural sloop placed on the main + jib', () => {
    const rig = createProceduralSloop()
    createSailTelltalesCue(rig)
    // Behavior, not exact count: the cue binds to whatever streamers the rig placed.
    expect(collectTelltales(rig).length).toBeGreaterThan(0)
  })

  it('places paired port/starboard streamers on both sails', () => {
    const rig = createProceduralSloop()
    createSailTelltalesCue(rig)
    expect(tagged(rig, 'main', 'port').length).toBeGreaterThan(0)
    expect(tagged(rig, 'main', 'port')).toHaveLength(tagged(rig, 'main', 'starboard').length)
    expect(tagged(rig, 'jib', 'port').length).toBeGreaterThan(0)
    expect(tagged(rig, 'jib', 'port')).toHaveLength(tagged(rig, 'jib', 'starboard').length)
  })

  it('under-trim lifts the windward telltales on only the affected sail', () => {
    const rig = createProceduralSloop()
    const cue = createSailTelltalesCue(rig)
    updateFor(cue, frameWithFeedback(feedback(0.8), feedback()))
    // Apparent wind from starboard: starboard face is windward.
    const mainWindward = tagged(rig, 'main', 'starboard')[0]
    const mainLeeward = tagged(rig, 'main', 'port')[0]
    const jibWindward = tagged(rig, 'jib', 'starboard')[0]
    expect(Math.abs(mainWindward.rotation.x)).toBeGreaterThan(Math.abs(mainLeeward.rotation.x))
    expect(Math.abs(mainWindward.rotation.x)).toBeGreaterThan(Math.abs(jibWindward.rotation.x) + toRad(10))
  })

  it('over-trim lifts the leeward telltales and a tack swaps physical sides', () => {
    const starboardRig = createProceduralSloop()
    const starboardCue = createSailTelltalesCue(starboardRig)
    updateFor(starboardCue, frameWithFeedback(feedback(0, 0.9), feedback()))
    expect(Math.abs(tagged(starboardRig, 'main', 'port')[0].rotation.x)).toBeGreaterThan(
      Math.abs(tagged(starboardRig, 'main', 'starboard')[0].rotation.x),
    )

    const portRig = createProceduralSloop()
    const portCue = createSailTelltalesCue(portRig)
    updateFor(portCue, frameWithFeedback(feedback(0, 0.9), feedback(), -Math.PI / 3))
    expect(Math.abs(tagged(portRig, 'main', 'starboard')[0].rotation.x)).toBeGreaterThan(
      Math.abs(tagged(portRig, 'main', 'port')[0].rotation.x),
    )
  })

  it('smooths the response instead of snapping every yarn to one angle', () => {
    const rig = createProceduralSloop()
    const cue = createSailTelltalesCue(rig)
    const frame = frameWithFeedback(feedback(1), feedback())
    cue.update(1 / 60, frame, { windSpeedMs: 6, windFromRad: Math.PI / 2 }, new Vector3())
    const first = Math.abs(tagged(rig, 'main', 'starboard')[0].rotation.x)
    updateFor(cue, frame, 20)
    const settled = Math.abs(tagged(rig, 'main', 'starboard')[0].rotation.x)
    expect(first).toBeGreaterThan(0)
    expect(first).toBeLessThan(settled)
    expect(settled).toBeLessThanOrEqual(toRad(RENDER_PARAMS.windViz.telltale.luffLiftDeg) + 0.1)
  })

  it('makes a deep luff disturb both faces while clean flow streams both yarns', () => {
    const rig = createProceduralSloop()
    const cue = createSailTelltalesCue(rig)
    updateFor(cue, frameWithFeedback(feedback(1), feedback()), 60)

    const windward = Math.abs(tagged(rig, 'main', 'starboard')[0].rotation.x)
    const leeward = Math.abs(tagged(rig, 'main', 'port')[0].rotation.x)
    expect(windward).toBeGreaterThan(toRad(12))
    expect(leeward).toBeGreaterThan(toRad(12))

    updateFor(cue, frameWithFeedback(feedback(), feedback()), 120)
    expect(Math.abs(tagged(rig, 'main', 'starboard')[0].rotation.x)).toBeLessThan(toRad(8))
    expect(Math.abs(tagged(rig, 'main', 'port')[0].rotation.x)).toBeLessThan(toRad(8))
  })

  it.each([Math.PI / 3, -Math.PI / 3])(
    'settles to the same teaching state at 30 and 60 Hz on apparent angle %s',
    (apparentAngleRad) => {
      const run = (dt: number) => {
        const rig = createProceduralSloop()
        const cue = createSailTelltalesCue(rig)
        const frame = frameWithFeedback(feedback(0, 0.85), feedback(), apparentAngleRad)
        for (let elapsed = 0; elapsed < 1 - 1e-9; elapsed += dt) {
          cue.update(dt, frame, { windSpeedMs: 6, windFromRad: Math.PI / 2 }, new Vector3())
        }
        return tagged(rig, 'main', 'port').concat(tagged(rig, 'main', 'starboard')).map((t) => [
          t.rotation.x,
          t.rotation.z,
        ])
      }

      const at30 = run(1 / 30)
      const at60 = run(1 / 60)
      for (let i = 0; i < at30.length; i++) {
        // The target yarn angle tumbles continuously, so integrations at two
        // cadences need semantic equivalence rather than bitwise identity.
        expect(Math.abs(at30[i][0] - at60[i][0])).toBeLessThan(toRad(0.5))
        expect(Math.abs(at30[i][1] - at60[i][1])).toBeLessThan(toRad(0.5))
      }
    },
  )

  it('settles on a deep broad reach, where no trim could ever quiet them', () => {
    // Dogfood regression: free sail, heading 149 into a northerly, sails eased
    // right out. The physics says NOT luffing at any sheet setting, but the
    // leeward telltales used to flail at full lift forever off raw stall
    // severity — telling the sailor they were wrong with no way to be right.
    const rig = createProceduralSloop()
    const cue = createSailTelltalesCue(rig)
    const env = { windFromRad: 0, windSpeedMs: 9 }
    const sim = createSimulator({
      initial: { heading: toRad(149) },
      env,
      controls: { rudder: 0, mainSheet: 0, jibSheet: 0 },
    })
    sim.stepN(8 * 60)
    const frame = sim.frame()
    expect(frame.luffing).toBe(false) // precondition: the sim agrees nothing is wrong

    for (let i = 0; i < 120; i++) cue.update(1 / 60, frame, env, new Vector3())

    const maxLift = toRad(RENDER_PARAMS.windViz.telltale.luffLiftDeg)
    for (const t of collectTelltales(rig)) {
      expect(Math.abs(t.rotation.x)).toBeLessThan(maxLift * 0.25)
    }
    cue.dispose()
  })

  it('toggles visibility and disposes without freeing the rig-owned meshes', () => {
    const rig = createProceduralSloop()
    const cue = createSailTelltalesCue(rig)
    const telltales = collectTelltales(rig)
    cue.setVisible(false)
    expect(telltales.every((t) => !t.visible)).toBe(true)
    cue.setVisible(true)
    expect(telltales.every((t) => t.visible)).toBe(true)
    expect(() => cue.dispose()).not.toThrow()
  })
})
