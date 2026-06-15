import { describe, expect, it } from 'vitest'
import { createSeededSimulator } from '../seedSimulator'

describe('createSeededSimulator', () => {
  it('opens already under sail — moving and heeled to leeward, not in irons', () => {
    const sim = createSeededSimulator()
    const { speedKn, heelDeg } = sim.readouts()
    expect(speedKn).toBeGreaterThan(0) // pre-rolled to speed, not dead in the water
    // Heading east with wind from the north (on the port beam) heels the boat to
    // leeward = starboard (+ per the sim's heel sign). Assert the sign, not |heel|,
    // so a wrong-way heel can't pass.
    expect(heelDeg).toBeGreaterThan(0)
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
