---
Created: 2026-07-28
Flow: design
Linear Project: First Tack
Linear Issue: none (direct user request)
Linear Branch: feat/aaa-ocean-render
Task: Raise the first-person sailing sim's render to AAA quality — ocean, sky, sail cloth, hull, wake, camera — verified by an adversarial visual-critic loop.
---

# AAA render quality

## Goal

The sim currently renders a stylized golden-hour scene: a mirror-flat water
plane, faceted triangular sails, an untextured hull, no wake, and an empty sky.
The target is the visual bar set by Sea of Thieves' ocean, eSail / Virtual
Regatta's sailing fidelity, and America's Cup broadcast footage — judged by
whether a viewer would take a still for a photograph.

Stack is fixed: raw Three.js `three@0.184.0` + React 19 + Vite + TypeScript,
extending the existing scene. No new renderer, no react-three-fiber, no new
runtime dependencies, no binary art assets (textures are generated in code).

## The enabling constraint: you cannot iterate on what you cannot see

Render quality is a visual bar no unit test asserts, and this repo's prior
render work carries a standing note that the headless preview tab suspends its
rAF loop, so live rendering could not be observed at all. Every quality claim
was therefore unverifiable. The first deliverable is the feedback loop itself:

- `RenderLoop.step(dt, render)` — the live frame body, callable outside rAF.
- `src/render/capture.ts` — named camera presets in the boat's local frame,
  with the teaching overlays (no-go wedge, telltales, wind arrows) forced to a
  known state so a critic grades the world, not the chart annotations.
- `scripts/shot.mjs` — drives it to PNGs (`npm run shot`), ~10 s for the sheet.

Two properties this had to get right, both learned the hard way:

- **Deterministic, never wall-clock.** Captures wind the world forward by an
  exact frame count at a fixed 60 Hz step. Otherwise two captures of the same
  preset differ by however many frames the machine snuck in, and an iteration
  loop cannot separate a real improvement from timing noise.
- **Headed, on the real GPU.** The headless shell reaches GL only through
  SwiftShader, which silently renders every `MeshStandardMaterial` pure black
  while the custom water and sky shaders render fine. That sheet reads as a
  catastrophic lighting bug that does not exist. A capture that lies is worse
  than no capture.

## Presets

`helm` (first-person, the product's default view), `hero` (three-quarter
chase), `water-grazing` (eye ~0.5 m off the surface to the horizon — the
harshest test; flat water dies here), `wake` (aft over the transom), `bow`,
`sail-detail`, `instruments` (overlays on, to check they still read as
annotations against a richer world).

## Workstreams

Ownership is partitioned by file so the streams can run concurrently in
isolated worktrees without fighting over the same modules.

**Wave 1**
1. **Ocean** — `src/render/ocean/**`, `water.ts`. Gerstner/spectral
   displacement with real silhouette, camera-centred LOD, Fresnel +
   subsurface scattering, steepness-driven whitecaps, wave-broken reflection.
   Exports a pure CPU sampling API that must agree with the GPU vertex shader —
   the boat later floats on this field, and any CPU/GPU drift means the hull
   swims through the surface.
2. **Atmosphere** — `src/render/atmosphere/**`, `sky.ts`, post-processing.
   Cloudscape, sun disc, directional aerial perspective, `EffectComposer`
   (bloom, grade, AA).
3. **Boat** — `src/render/boat/**`. Decompose the 753-line `proceduralSloop`,
   then sail camber/twist, procedural cloth with seams and panels, backlit
   translucency, luffing motion; hull fairness, deck and cockpit detail.

**Wave 2** (depends on the ocean's height field and the wave-1 integration)
4. **Wake, spray and foam** — bow wave, Kelvin wake, transom, waterline foam.
5. **Boat-on-waves** — buoyancy coupling: pitch, roll and heave from the
   actual wave field rather than a boat pinned to y=0.
6. **Camera and composition** — a first-person helm view worth sitting in,
   heel coupling, motion.

## Verification

Unit tests hold the invariants that *are* assertable (CPU/GPU wave parity,
preset sanity, frame-convention agreement) and the suite must stay green.
Everything else is graded by an adversarial critic loop: capture the sheet,
have a dedicated critic agent judge each still against real sailing footage and
shipped sailing games, and iterate until it stops finding tells. See
`docs/plans/2026-07-28-002-visual-critic-rubric.md`.

## Deliberately not doing

- Not switching to react-three-fiber or a different renderer.
- Not adding binary texture/model assets — everything procedural, in code.
- Not touching sim physics. This is a render workstream; the sim owns the
  boat's motion and the render layer mirrors it.
