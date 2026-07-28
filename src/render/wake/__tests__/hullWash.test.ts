import { describe, expect, it } from 'vitest'
import { STATIONS, overhang } from '../../boat/hullLines'
import { RENDER_PARAMS } from '../../renderParams'
import { washStation } from '../hullWash'

/**
 * The wash sheet's inner edge has to sit ON the topsides. A couple of
 * centimetres of disagreement between this and the hull's real waterline beam
 * leaves a lit gap between the boat and its own bow wave at exactly the range
 * the `waterline` capture preset frames — so the sheet reads the actual lines
 * plan rather than approximating it, and this pins that it still does.
 */

const AFT = RENDER_PARAMS.wake.washAftM

describe('washStation', () => {
  it('starts at the stem and ends abaft the transom', () => {
    const stemZ = overhang(0, STATIONS[0][0])
    const sternZ = overhang(0, STATIONS[STATIONS.length - 1][0])
    expect(washStation(0, AFT).z).toBeCloseTo(stemZ, 6)
    expect(washStation(1, AFT).z).toBeCloseTo(sternZ + AFT, 6)
  })

  it('accounts for the stem rake rather than using the raw station table', () => {
    // The lines plan is a table of half-breadths at a fore-and-aft position,
    // which makes both ends vertical slabs; `overhang` shears them into a raked
    // stem and an overhanging transom. The sheet has to start where the stem
    // actually cuts the water.
    expect(washStation(0, AFT).z).toBeLessThan(STATIONS[0][0])
  })

  it('reads the hull half-beam from the lines plan, monotonically along z', () => {
    let previous = -Infinity
    for (let i = 0; i <= 60; i++) {
      const s = i / 60
      const station = washStation(s, AFT)
      expect(station.z).toBeGreaterThan(previous)
      previous = station.z
      expect(station.halfBeam).toBeGreaterThan(0)
      // No station may be wider than the hull's greatest KNUCKLE beam (1.30).
      // This bound used to be the greatest WATERLINE beam (1.2), which is what
      // the sheet used to be built from — and that was the bug: the topsides
      // flare outboard of the waterline, so a sheet sized to the waterline
      // starts inside the hull and paints froth on the planking. The sheet now
      // starts at the widest section, so the ceiling moves with it. 1.35 rather
      // than the 1.30 control value: STATIONS is a Catmull-Rom resample of
      // CONTROL_STATIONS, and the spline overshoots the max-beam knuckle by a
      // centimetre or so between control points.
      expect(station.halfBeam).toBeLessThanOrEqual(1.35)
    }
  })

  it('is fine at the stem and full amidships', () => {
    // A sheet whose inner edge does not narrow at the bow puts the bow wave a
    // third of a metre off the stem, in mid-air.
    expect(washStation(0, AFT).halfBeam).toBeLessThan(0.1)
    expect(washStation(0.45, AFT).halfBeam).toBeGreaterThan(0.9)
  })

  it('tapers in abaft the transom, where the two quarter waves converge', () => {
    const sternZ = overhang(0, STATIONS[STATIONS.length - 1][0])
    const transom = washStation(1, 0).halfBeam
    const aft = washStation(1, AFT).halfBeam
    expect(washStation(1, AFT).z).toBeGreaterThan(sternZ)
    expect(aft).toBeLessThan(transom)
    expect(aft).toBeGreaterThan(0)
  })

  it('is continuous across the transom, so the sheet has no step in it', () => {
    const sternZ = overhang(0, STATIONS[STATIONS.length - 1][0])
    const stemZ = overhang(0, STATIONS[0][0])
    // s at which the station is exactly the stern.
    const sStern = (sternZ - stemZ) / (sternZ + AFT - stemZ)
    const before = washStation(sStern - 0.004, AFT).halfBeam
    const after = washStation(sStern + 0.004, AFT).halfBeam
    expect(Math.abs(after - before)).toBeLessThan(0.05)
  })
})
