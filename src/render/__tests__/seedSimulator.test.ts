import { describe, expect, it } from 'vitest'
import { createSeededSimulator } from '../seedSimulator'

describe('createSeededSimulator', () => {
  it('opens already under sail — moving and heeled, not in irons', () => {
    const sim = createSeededSimulator()
    const { speedKn, heelDeg } = sim.readouts()
    expect(speedKn).toBeGreaterThan(0) // pre-rolled to speed, not dead in the water
    expect(Math.abs(heelDeg)).toBeGreaterThan(0) // carrying heel on the beam reach
  })

  it('seeds the beam-reach heading (east) before the player takes the helm', () => {
    const sim = createSeededSimulator()
    // Heading stays near the seeded east (pi/2) after the short pre-roll.
    expect(sim.state.heading).toBeGreaterThan(Math.PI / 4)
    expect(sim.state.heading).toBeLessThan((3 * Math.PI) / 4)
  })

  it('starts with the rudder centered (the player steers from here)', () => {
    expect(createSeededSimulator().controls.rudder).toBe(0)
  })
})
