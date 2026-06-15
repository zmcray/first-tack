---
Created: 2026-06-14
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-169
Linear Branch: zack/mcr-169-wind-visualization-layer
Task: Wind visualization layer — drifting wind particles, true/apparent wind arrows, sail telltales, no-go wedge overlay, all toggleable
---

# feat: Wind visualization layer (MCR-169)

## Summary

Add a render-only **wind visualization layer** over the existing 3D scene: four independently-toggleable cues that make the invisible wind visible — drifting wind-field particles, a true-wind + apparent-wind arrow pair on the boat, sim-driven sail telltales, and a no-go wedge overlay on the water. Every cue is driven by the headless sim's authoritative state (`SimFrame` / `Environment`), never recomputed in the render layer. The layer follows the established render-subsystem shape: a `createWindViz(...): WindVizHandles` factory with an `update(dt, …)` method wired into the per-frame loop, a `setLayer(name, on)` toggle surface, and an explicit `dispose()`. A small HUD control panel exposes the four toggles; the default is minimal (per Mayer's coherence principle).

This work **stacks on the unmerged MCR-168 scene** (branch `zack/mcr-168-3d-scene-water-sloop-camera`, open PR). The MCR-169 branch is cut from the MCR-168 branch and its PR targets that branch until MCR-168 merges to `main`.

---

## Problem Frame

Sailing is taught by making wind direction and airflow legible, but the current scene renders only the boat, water, and sky — the wind is invisible. Per the PRD, this layer is the **highest teaching ROI per build-hour**: it makes the subject of the entire app (wind, points of sail, the no-go zone) visible. The dominant risk is not feasibility (the patterns are solved) but **visual clutter** — so every cue is independently toggleable and the default is minimal, with concurrent feedback intended to fade as competence grows (the guidance hypothesis).

The headless physics core (MCR-167) already computes and exposes true wind, apparent wind, and the no-go half-angle. The 3D scene (MCR-168) already provides a stable `BoatRig`, a pure sim→Three `frameAdapter`, a zero-allocation render loop, strict GPU-dispose discipline, and a HUD chrome. This layer is therefore a **presentational consumer** of existing seams, not new architecture.

---

## Requirements

Traceable to the PRD section "### Wind visualization layer" (origin: `~/Documents/Work/30_Projects/First-Tack/docs/strategy/2026-06-12-first-tack-v1-prd.md`) and Linear MCR-169.

- **R1 — Wind-field particles.** Drifting particles across the water surface that move along the true-wind direction, conveying wind flow and speed.
- **R2 — True + apparent wind arrows.** A true-wind arrow (world direction, from `env.windFromRad`) and an apparent-wind arrow (bow-relative, from `frame.apparent.angleRad`) anchored at the masthead, visually distinct.
- **R3 — Sail telltales.** Telltales on the main and jib that stream with the apparent wind and visibly react to luffing (the existing static decorative telltales become sim-driven).
- **R4 — No-go wedge overlay.** A translucent wedge on the water spanning ±`NO_GO_HALF_ANGLE_RAD` (40°) around the wind's FROM direction, centered on the boat, sourced from the sim constant (never a literal).
- **R5 — Per-layer toggles, default minimal.** Each of the four cues toggles independently from a HUD control; the default state is minimal (one primary cue on, the rest off).
- **R6 — Driven by real sim state.** All cues read `sim.frame()` / `sim.env` / sim events; the render layer recomputes no wind quantity.
- **R7 — Sign math quarantined + tested.** Every sim→Three directional conversion the layer needs is a pure, unit-tested helper in `frameAdapter.ts` — no inline sign math at a render call site.
- **R8 — GPU-clean.** All geometry/materials/textures the layer allocates are freed on dispose and survive a StrictMode double-mount and a context-restore rebuild (the `Points` dispose trap is handled explicitly).
- **R9 — Performance.** `windViz.update()` allocates nothing per frame (reused scratch); particles are a single pooled/instanced system mutated in place. Respects the existing budget (shadows off, `maxPixelRatio` 2).

**Success criteria:** `npm test` (vitest) green, `tsc -b` clean, `npm run lint` clean; the four cues render correctly from live sim state and toggle independently; a screenshot confirms the cues read clearly with no clutter at the default (per the project's visual-fidelity bar).

---

## Acceptance Criteria

Concrete, replacing the issue's "to be defined during build":

1. **AC1 — Particles** drift across the water along the true-wind direction at a density/speed set from `RENDER_PARAMS.windViz`; the system is a single instanced/`Points` object whose buffers are mutated in place (no geometry rebuild per frame).
2. **AC2 — True arrow** points to the world wind-FROM azimuth (independent of boat heading); **apparent arrow** matches `frame.apparent.angleRad` bow-relative; both sit at masthead height and are visually distinguishable. With a known wind and heading, each arrow's Three yaw equals the value returned by the corresponding `frameAdapter` helper (asserted in a test against a real `Simulator` frame).
3. **AC3 — Telltales** stream aft along the apparent-wind direction and switch to a "luffing" presentation when `frame.luffing` is true (or on `luff_start`/`luff_end` events).
4. **AC4 — No-go wedge** spans exactly ±`NO_GO_HALF_ANGLE_RAD` around `env.windFromRad`, sits just above the waterline (no z-fighting), is translucent + unlit + `depthWrite:false`, and recenters on the boat each frame. A test asserts the wedge half-angle equals the sim constant and its yaw equals the `frameAdapter` helper output.
5. **AC5 — Toggles**: each cue enables/disables independently via `windViz.setLayer(name, on)`, wired to a HUD control panel; the documented default-minimal state is applied at startup.
6. **AC6 — Zero per-frame alloc** in `windViz.update()` (reused scratch vectors), verified by code review against the loop's established pattern.
7. **AC7 — Dispose**: `windViz.dispose()` is invoked from `scene.ts`'s `dispose()`; after a mount→unmount→remount cycle and a simulated context-restore rebuild, no `windViz` GPU resource leaks (the `Points`/custom-texture path is freed explicitly).
8. **AC8 — Math**: all new directional conversions are pure exported `frameAdapter` helpers with passing compass-case tests; `grep` shows no `-` sign mapping or `windFromRad`→yaw arithmetic inline in `windViz.ts`.
9. **AC9 — Scope**: no `src/sim` changes (physics untouched); no Water-material gust/cat's-paw darkening (deferred to MCR-182).
10. **AC10 — Gates**: `npm test`, `tsc -b`, `npm run lint` all green; screenshot verification attached to the PR.

---

## Key Technical Decisions

- **KTD1 — A `WindVizHandles` subsystem, not scattered meshes.** Follow the established render-subsystem shape (`WaterHandles`, `CameraRig`, `BoatView`): one `src/render/windViz.ts` exporting `createWindViz(scene, rig, …): WindVizHandles` with `update(dt, frame, env, boatPos, yaw)`, `setLayer(layer, on)`, and `dispose()`. Add `windViz` to `SceneHandles` (`scene.ts`) and to the loop destructure (`loop.ts`). *Rationale:* matches every other scene element; gives one dispose seam and one update seam.
- **KTD2 — Read wind exclusively from `SimFrame`/`Environment`.** True wind = `env.windFromRad` (world) + `frame.twa` (bow-relative); apparent wind = `frame.apparent` (`{speed, angleRad}`); luff = `frame.luffing` / telemetry events. *Rationale:* the documented "one frame, one truth" rule (MCR-167); prevents the visual from disagreeing with the physics.
- **KTD3 — All sign conversions in `frameAdapter.ts` with tests.** Add `windFromToThreeYaw(windFromRad)` (world FROM-azimuth → Three yaw for the wedge + true arrow) and a bow-relative apparent-angle → local-yaw helper. *Rationale:* frame-convention sign errors are the project's named bug class; quarantine + compass-case tests are mandatory.
- **KTD4 — No-go wedge half-angle sourced from the sim.** Import `NO_GO_HALF_ANGLE_RAD` from `src/sim`; never hardcode 40°. *Rationale:* single source of truth so the wedge can't silently disagree with where the sim stalls the boat.
- **KTD5 — True arrow follows position only; apparent arrow follows heading.** Parent the true-wind arrow above the `yaw` group (tracks `boatPos`, world-rotated by `windFromToThreeYaw`); parent the apparent-wind arrow under the `yaw` group (inherits heading) then rotate by the apparent angle. *Rationale:* a true-wind arrow that rotated with the boat would be wrong; this split is the correctness crux and is exactly the kind of coupling the nested-group hierarchy was built to prevent.
- **KTD6 — Masthead anchor as a render param, not a contract change.** Anchor the arrow group at a masthead offset from `RENDER_PARAMS.windViz` (mast-top ≈ local `(0, 10.55, -0.5)`), parented under the `heel` group — do **not** add a node to the `BoatRig` contract. *Rationale:* the rig contract is for animation handles and must stay stable for the MCR-185 GLTF swap; a decoration anchor is a render concern and the offset can be re-tuned per model later.
- **KTD7 — Particles as one pooled system with explicit dispose.** Single instanced `Mesh` or `Points` with buffers allocated once and mutated in place; recycle particles that drift past the field radius. Give `WindVizHandles.dispose()` and call it from `scene.ts dispose()` **before** `scene.clear()`. *Rationale:* `scene.traverse` only auto-disposes `instanceof Mesh`; a `Points` system would leak on every StrictMode remount/context-restore.
- **KTD8 — Telltales: make the existing decorative streamers sim-driven.** The procedural sloop already adds `MeshBasicMaterial` telltale boxes on the boom/jib; this layer drives their orientation/state from apparent wind + luff rather than adding a parallel set. *Rationale:* avoids two telltale systems; reuses the established `palette.telltale` coral accent.

---

## Out of Scope / Scope Boundaries

In scope: exactly the four cues in R1–R4, their toggles (R5), and the wiring/tests above.

**Explicit non-goals (kick-back rule — do not expand here):**
- **Water-surface gust / cat's-paw darkening.** The `water.ts` material carries a comment tagging it an "MCR-169 seam," but the PRD scopes gusts/shifts/chop to **Conditions variety (MCR-182, deferred, M4+)**. Treat the PRD as authoritative: the no-go wedge is a separate translucent overlay mesh, not a Water-material patch. If the wedge later wants a water-material treatment, that is a follow-up.
- **Any `src/sim` change.** Physics, telemetry constants, and the frame schema are inputs, not editable here.
- **Per-lesson/per-drill toggle policy.** The mechanism (independent toggles + a minimal default) ships here; which layers a given lesson/drill forces on is owned by the Lessons/Drill engines (MCR-172/175).
- **The GLTF model swap (MCR-185).** Anchors are designed to survive it (KTD6) but the swap itself is its own issue.

### Deferred to Follow-Up Work
- Capture this subsystem with `/ce-compound` once landed — it establishes the first water-overlay and instanced-particle patterns, and `docs/solutions/` does not yet exist.
- Optional: promote the masthead offset into the `BoatRig` contract if MCR-185 shows per-model anchors are needed.

---

## High-Level Technical Design

Data flow per frame (all inside the existing `loop.ts` rAF tick — no second clock):

```
sim.tick(dt)                         # the one accumulator (unchanged)
  │
  ├─ frame = sim.frame()             # SimFrame: { apparent:{speed,angleRad}, twa, luffing, rig, ... }
  ├─ env   = sim.env                 # { windFromRad, windSpeedMs }
  ├─ boatPos (reused Vector3), yaw   # already computed in the loop
  │
  ▼
windViz.update(dt, frame, env, boatPos, yaw)
  ├─ particles : advance buffers in place along windFromToThreeYaw(env.windFromRad); recenter field on boatPos
  ├─ trueArrow : group above `yaw`, position=boatPos@masthead, rotation.y = windFromToThreeYaw(env.windFromRad)
  ├─ apptArrow : group under `yaw`,  rotation.y = apparentBowAngleToLocalYaw(frame.apparent.angleRad)
  ├─ telltales : orient/flag from frame.apparent.angleRad + frame.luffing
  └─ wedge     : position=boatPos, rotation.y = windFromToThreeYaw(env.windFromRad), arc = ±NO_GO_HALF_ANGLE_RAD
```

Parenting (why it's correct):

```
scene
 └─ rig.root
     ├─ (above yaw) trueWindArrow         # world wind dir — must NOT inherit heading
     └─ rig.yaw                           # heading
         ├─ apparentWindArrow @masthead   # bow-relative — inherits heading
         └─ rig.heel
             ├─ boom → telltales          # inherit heading + heel
             └─ jib  → telltales
 ├─ noGoWedge                             # world-anchored to boatPos, world-rotated to wind
 └─ windParticles                         # world-anchored field, recentred on boatPos
```

Toggle surface: `windViz.setLayer('particles'|'trueArrow'|'apparentArrow'|'telltales'|'wedge', on)` flips each group's `.visible`; the HUD panel holds the four toggles and is the only wind-viz element that opts back into pointer events.

---

## Implementation Units

Test-first throughout (flow:standard): for each feature-bearing unit, write the failing test before the implementation. Pure math (U1) and behavior-from-sim assertions (U3–U6) are unit-tested headlessly; GL construction uses the established smoke-test pattern (`try/catch` skip, assert structure + `update` does-not-throw).

### U1. frameAdapter wind-direction helpers (pure, test-first)
- **Goal:** Add the pure sim→Three directional conversions the layer needs, quarantined in the adapter.
- **Requirements:** R7; supports R2, R4.
- **Dependencies:** none.
- **Files:** `src/render/frameAdapter.ts`, `src/render/__tests__/frameAdapter.test.ts`.
- **Approach:** Add `windFromToThreeYaw(windFromRad)` (compass FROM-azimuth, 0 = from north, +clockwise → Three yaw about +Y, mirroring the existing `headingToThreeYaw` derivation and the `0 - n` idiom) and `apparentBowAngleToLocalYaw(angleRad)` (bow-relative apparent angle, + = from starboard → local yaw under the boat's `yaw` group). Keep both pure; no `three` import beyond types already used.
- **Patterns to follow:** existing `headingToThreeYaw` / `heelToThreeRoll` and their derivation comments; `0 - n` zero-sign idiom.
- **Test scenarios:**
  - `windFromToThreeYaw(0)` (wind from north) orients the wedge/true-arrow toward Three −Z (north); assert exact value with `toBeCloseTo(…, 12)`.
  - Wind from east (`windFromRad = π/2`) maps to the +X-facing yaw; wind from south and west each checked.
  - `apparentBowAngleToLocalYaw(0)` = dead-ahead (aligns with bow −Z under yaw group); +angle (from starboard) rotates to the starboard side, −angle to port — assert sign direction explicitly.
  - Zero inputs return `+0`, never `-0`.
- **Verification:** new tests pass; no other file imports changed.

### U2. windViz subsystem skeleton + params + lifecycle wiring
- **Goal:** Stand up `createWindViz`/`WindVizHandles`, the `RENDER_PARAMS.windViz` block, and wire `update`/`dispose` into the scene + loop — with no cue logic yet.
- **Requirements:** R5 (toggle plumbing), R8, R9; foundation for R1–R4.
- **Dependencies:** U1.
- **Files:** `src/render/windViz.ts` (new), `src/render/renderParams.ts`, `src/render/scene.ts`, `src/render/loop.ts`, `src/render/__tests__/windViz.test.ts` (new).
- **Approach:** `createWindViz(scene, rig, params): WindVizHandles` returns `{ update(dt, frame, env, boatPos, yaw), setLayer(layer, on), dispose() }`, creating empty named groups for each cue (added to `scene`/rig per the parenting map). Add a `windViz` block to `RENDER_PARAMS` (plain data, no `three` import): particle `{count, fieldRadiusM, heightM, speedScale, sizeM, color}`, `trueArrow`/`apparentArrow` `{lengthScaleM, color, headM}`, `telltale` `{lengthM}` (reuse `palette.telltale`), `wedge` `{opacity, color, yOffsetM}`, and `mastheadOffsetM`. In `scene.ts`: construct `windViz` after the rig, add to `SceneHandles`, and call `windViz.dispose()` inside `dispose()` **before** `scene.clear()`. In `loop.ts`: add `windViz` to the `handles` destructure and call `windViz.update(dt, sim.frame(), sim.env, boatPos, yaw)` (slot after `water.update`).
- **Patterns to follow:** `WaterHandles`/`CameraRig` factory+`update` shape; `scene.ts` dispose sweep + explicit `envTarget.dispose()` precedent; loop's reused-`boatPos` zero-alloc discipline.
- **Test scenarios:**
  - `createWindViz` returns handles with the five named groups present (`getObjectByName` or group refs); construct guarded by `try/catch` skip per the GL smoke-test convention.
  - `setLayer('wedge', false)` sets that group's `.visible = false`; re-enabling restores it.
  - `update(dt, frame, env, boatPos, yaw)` does not throw on a real `Simulator` frame.
  - `dispose()` does not throw and is idempotent.
- **Verification:** scene mounts with the empty layer wired; existing tests still green; `tsc -b` clean.

### U3. No-go wedge overlay
- **Goal:** Render the ±40° no-go wedge on the water, centered on the boat and oriented to the wind.
- **Requirements:** R4, R6, R7.
- **Dependencies:** U1, U2.
- **Files:** `src/render/windViz.ts`, `src/render/__tests__/windViz.test.ts`.
- **Approach:** Build a flat wedge/sector geometry in the XZ plane from `NO_GO_HALF_ANGLE_RAD` (imported from `src/sim`), `MeshBasicMaterial` (unlit, `transparent`, `opacity` from params, `side: DoubleSide`, `depthWrite: false`), at `y = wedge.yOffsetM` above the waterline. Each frame set `wedge.position` to `boatPos` and `wedge.rotation.y = windFromToThreeYaw(env.windFromRad)`. World-anchored (sibling of rig), not parented to the boat.
- **Patterns to follow:** `buoys.ts` static-geometry factory; telltale `MeshBasicMaterial` unlit precedent; `water.update` recenter-on-boat pattern.
- **Test scenarios:**
  - Wedge half-angle equals `NO_GO_HALF_ANGLE_RAD` (assert geometry arc derived from the constant, not a literal).
  - For a given `env.windFromRad`, `wedge.rotation.y` equals `windFromToThreeYaw(windFromRad)` (drive via `update`).
  - Wedge `position` tracks the supplied `boatPos`.
  - `wedge.material.depthWrite === false` and `transparent === true`.
- **Verification:** wedge renders flush on the water pointing into the wind; toggling hides it.

### U4. True + apparent wind arrows on the rig
- **Goal:** Render the two masthead arrows with correct, decoupled rotations.
- **Requirements:** R2, R6, R7; KTD5, KTD6.
- **Dependencies:** U1, U2.
- **Files:** `src/render/windViz.ts`, `src/render/__tests__/windViz.test.ts`.
- **Approach:** Two arrow groups (custom thin cylinder+cone, or `ArrowHelper`) at masthead height (`mastheadOffsetM`). True arrow parented above `rig.yaw` (position = `boatPos` + masthead Y, `rotation.y = windFromToThreeYaw(env.windFromRad)`) so it shows world wind direction independent of heading. Apparent arrow parented under `rig.yaw` at the masthead offset, `rotation.y = apparentBowAngleToLocalYaw(frame.apparent.angleRad)`, optionally scaled by `frame.apparent.speed`. Distinct colors from params. Reuse one scratch vector; no per-frame alloc.
- **Patterns to follow:** `boatView.update` "bind to sim rig pose, not a recomputation"; zero-alloc scratch in `cameraRig`.
- **Test scenarios:**
  - Drive `update` with a real `createSimulator(...).stepN(n)` frame on a known heading + wind; assert `trueArrow.rotation.y === windFromToThreeYaw(env.windFromRad)` and `apparentArrow.rotation.y === apparentBowAngleToLocalYaw(frame.apparent.angleRad)` (`toBe`/`toBeCloseTo`).
  - Changing heading rotates the apparent arrow but leaves the true arrow's world yaw unchanged (the decoupling crux).
  - Apparent arrow length responds to `frame.apparent.speed` if scaling is enabled.
- **Verification:** arrows sit at the masthead; true arrow holds world direction as the boat turns; toggling hides each independently.

### U5. Sim-driven sail telltales
- **Goal:** Make the main/jib telltales stream with apparent wind and flag luffing.
- **Requirements:** R3, R6, R7.
- **Dependencies:** U1, U2.
- **Files:** `src/render/windViz.ts`, `src/render/boat/proceduralSloop.ts` (expose/animate the existing telltale meshes), `src/render/__tests__/windViz.test.ts`.
- **Approach:** Drive the orientation of the existing telltale streamers (currently static `BoxGeometry` boxes on the boom/jib) from `apparentBowAngleToLocalYaw(frame.apparent.angleRad)`; switch to a "luffing" presentation (e.g. agitated/limp angle or color) when `frame.luffing` is true. Expose the telltale meshes from `createProceduralSloop` (or look them up) so `windViz` can animate them without duplicating geometry. Keep them parented to boom/jib so they inherit heading + heel.
- **Patterns to follow:** existing `telltale()` factory + `palette.telltale`; rig-attached cues inherit transforms via parenting; sign math via U1 helper only.
- **Test scenarios:**
  - Telltale streaming angle maps from `frame.apparent.angleRad` via the U1 helper (assert against a real frame).
  - `frame.luffing === true` switches telltales to the luffing presentation; `false` restores streaming.
  - Telltales remain children of the boom/jib nodes (transform inheritance preserved).
- **Verification:** telltales stream aft on a reach and break/luff when head-to-wind; toggling hides them.

### U6. Drifting wind-field particles
- **Goal:** A pooled particle field drifting along the true wind, recentered on the boat.
- **Requirements:** R1, R6, R7, R8, R9.
- **Dependencies:** U1, U2.
- **Files:** `src/render/windViz.ts`, plus a small pure helper module if particle-advance math is extracted (e.g. `src/render/windParticles.ts` + `__tests__`), `src/render/__tests__/windViz.test.ts`.
- **Approach:** One instanced `Mesh` (preferred — auto-freed by the scene sweep) or `Points` system of `count` particles seeded across `fieldRadiusM` at `heightM`. Each frame advance positions in place along `windFromToThreeYaw(env.windFromRad)` by `windSpeedMs * speedScale * dt`; wrap/recycle particles that leave the field, recentering the field on `boatPos`. Allocate all buffers + scratch once at construction; mutate `position` attribute with `needsUpdate = true`. If `Points`, ensure `dispose()` frees its geometry/material (the trap from KTD7). Extract the pure wrap/advance math into a tested helper.
- **Patterns to follow:** zero-alloc loop discipline; `water.update` advancing off `dt`; instanced/single-draw-call preference; explicit dispose.
- **Test scenarios:**
  - Field constructs with the configured `count`.
  - Pure advance helper: a particle moves by the expected delta given `(dt, windFromRad, speed)`; direction matches `windFromToThreeYaw`.
  - Wrap logic recycles a particle once it passes `fieldRadiusM` (boundary case) back into the field.
  - `dispose()` frees the particle geometry/material (no leak across a simulated remount).
  - `update` performs no allocation (reviewed; helper is pure with out-params).
- **Verification:** particles drift downwind and stay around the boat; density reads well in a screenshot at default; toggling hides them.

### U7. HUD toggle panel
- **Goal:** Expose the four cues as independent toggles, default minimal, wired to `setLayer`.
- **Requirements:** R5.
- **Dependencies:** U2 (toggle API), and the cues (U3–U6) for the live targets.
- **Files:** `src/app/Hud.tsx`, `src/app/SimCanvas.tsx` (pass a toggle callback / wire to `handles.windViz.setLayer`), `src/index.css` (panel styling), `src/app/__tests__/` (if a HUD test harness exists) or a small pure mapping test.
- **Approach:** Add a compact wind-cue toggle panel to the HUD (opts back into pointer events, like the existing Logbook control). Each toggle calls `windViz.setLayer(layer, on)`. Apply the documented default-minimal state at startup: **no-go wedge ON, particles/arrows/telltales OFF** (single highest-ROI, lowest-clutter primary cue; overridable later per lesson/drill). Keep the panel presentational; the source of truth is `windViz` layer visibility.
- **Patterns to follow:** `Hud.tsx` presentational chrome; `pointer-events:none` layer with opt-in controls; SimCanvas owning the imperative handles.
- **Test scenarios:**
  - Toggling a control invokes `setLayer` with the matching layer name and boolean (pure mapping/handler test).
  - Default-minimal state on mount enables only the no-go wedge.
  - `Test expectation: visual` for panel styling (verified via screenshot, not unit test).
- **Verification:** panel toggles each cue live; default shows only the wedge; screenshot confirms clean default and legible cues when enabled.

---

## Risks & Mitigations

- **Sign/coupling bugs (the named bug class).** Mitigation: U1 quarantines every conversion with compass-case tests; KTD5 decouples the true vs apparent arrow via parenting; arrow/wedge tests assert rotations equal the helper outputs.
- **GPU leak from `Points`.** Mitigation: KTD7 — explicit `windViz.dispose()` wired into `scene.ts`, plus a dispose test; prefer instanced `Mesh`.
- **Frame-rate regression from particles.** Mitigation: single pooled system, in-place buffer mutation, zero per-frame alloc, shadows-off budget respected; screenshot + frame check before PR.
- **Visual clutter.** Mitigation: independent toggles + default-minimal (wedge only); screenshot verification per the project's visual-fidelity bar.
- **Stacking on unmerged MCR-168.** Mitigation: branch from the MCR-168 branch and target the PR there; rebase onto `main` and retarget once MCR-168 merges.

---

## Sources & Research

- Origin PRD: `~/Documents/Work/30_Projects/First-Tack/docs/strategy/2026-06-12-first-tack-v1-prd.md` → "### Wind visualization layer".
- Codebase seams (read): `src/render/scene.ts`, `src/render/loop.ts`, `src/render/frameAdapter.ts`, `src/render/boat/rigContract.ts`, `src/render/boat/proceduralSloop.ts`, `src/render/buoys.ts`, `src/render/renderParams.ts`, `src/render/water.ts`, `src/app/Hud.tsx`, `src/app/SimCanvas.tsx`, `src/sim/telemetry.ts`, `src/sim/integrator.ts` (`SimFrame`), `src/sim/wind.ts`, `src/sim/index.ts`.
- Institutional learnings (code comments + `[MCR-167]`/`[MCR-168]` commits; `docs/solutions/` does not yet exist): named-bug-class sign discipline, `dispose()`-not-`forceContextLoss`, zero-alloc loop, one-frame-one-truth, `NO_GO_HALF_ANGLE_RAD` single source, BoatRig stability for MCR-185, performance budget (shadows off, pixel-ratio 2).
