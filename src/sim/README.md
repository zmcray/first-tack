# First Tack ... sim core

Headless sailing physics (MCR-167). Pure TypeScript, no rendering
dependencies, no WASM, no async init. State in, state out, bit-for-bit
deterministic at a fixed 60 Hz timestep.

## Conventions

- SI units: meters, seconds, radians, kg, N. Knots/degrees only at the edges
  (`msToKnots`, `toDeg`).
- World frame: X = east, Y = north. `heading` 0 = north, positive clockwise.
- Wind is stored as the direction it blows FROM.
- Body frame: `u` surge (+forward), `v` sway (+starboard), `r` yaw (+clockwise).
- Signed wind angles off the bow: positive = wind from starboard.

## Model

3-DOF force model (surge, sway, yaw) with heel derived from sail side force
through a first-order lag. Sails, keel, and rudder are foils: attached-flow
lift below stall blending to the flat plate (`Cl = sin 2a`, `Cd = 1 - cos 2a`)
post-stall; sail lift also fades at tiny alpha (camber fade — a pinching sail
back-winds before geometric zero, which is where the no-go zone comes from).
Apparent wind is vector subtraction. Hull drag is linear + quadratic.
Semi-implicit Euler with body-frame transport terms.

Steering is physical (feel pass, 2026-07): the rudder is a foil in the local
water flow (u, v - r*lever), so authority scales with speed, hard-over stalls
and brakes, sternway reverses the helm, and the blade's own flow feedback
provides most yaw damping at speed while a slow boat mid-tack keeps the yaw
momentum that carries the bow through the eye. The sails carry real helm
balance through CE lead levers (main aft rounds up, jib forward bears away),
weighted by flow attachment so a stalled or flogging sail steers nothing.

Nothing in here knows what a no-go zone is. The test suite proves the
curriculum anyway:

- the no-go zone emerges (`curriculum.test.ts`)
- best upwind VMG sits at a close-hauled angle
- a beam reach outruns close-hauled and a dead run
- over-sheeting stalls and slows the boat
- a tack carries through head-to-wind on momentum

## API

```ts
import { createSimulator } from './sim'

const sim = createSimulator({ env: { windSpeedMs: 6, windFromRad: 0 } })
sim.setControls({ rudder: 0.2, mainSheet: 0.7, jibSheet: 0.6 })
sim.tick(dtSeconds)        // render loop: fixed-step accumulator inside
sim.readouts()             // speedKn, awaDeg, twaDeg, heelDeg, vmgKn, ...
sim.onEvent(e => ...)      // luff_start/end, no_go_entry/exit, tack_complete,
                           // jibe_complete, point_of_sail_change
```

`createSimulator` is the one public seam; the barrel additionally exports only
the shared vocabulary (types, vec math, `initialState`, `FIXED_DT`,
`pointOfSail`, `NO_GO_HALF_ANGLE_RAD`, the event types). `step()` and the rest
of the physics internals are pure but private to `sim/`. The telemetry event
names are stable API for the M2/M3 teaching layers ... renaming one is a
breaking change.
