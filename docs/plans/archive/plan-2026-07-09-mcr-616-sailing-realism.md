---
Created: 2026-07-09T23:55:00-04:00
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-616
Linear Branch: zack/mcr-616-polish-sailing-realism-helm-response-sail-feedback-and
Task: Polish helm response, sail feedback, telltales, boat presentation, and island environment
---

# MCR-616 — Sailing realism and environment polish

## Problem

The existing physical rudder and sail-force model is credible at steady state, but the experience still communicates in abrupt, synthetic steps:

- Keyboard helm input changes rudder velocity instantly, while an inner-20% course-keeping assist switches most yaw damping on and off over a very narrow band.
- The passive helm trim accumulator absorbs centered-rudder force, leaving hidden steering memory after small corrections.
- Sail luffing is exposed as a binary flag even though the force model already knows continuous attachment and stall.
- All telltales move together from the whole-boat `main AND jib` luff flag. They cannot distinguish main from jib, windward from leeward, under-trim from over-trim, or one tack from the other.
- Sail cloth changes as one rigid scale, and the islands are regular stacked cones with hundreds of individual palm-frond draw calls.
- The in-progress masthead wind UI removes access to the world-anchored true-wind cue and needs responsive/browser validation.

## Who it is for

A beginner using free sail to build the feel/sight loop that transfers to a real keelboat: make a small correction, watch the bow load into the turn, trim until both telltales stream, and use stable landmarks to read course and leeway.

## 10x version

Every visible cue agrees with the same simulation frame: the helm accelerates and releases like a hand on a tiller; hull lateral resistance damps yaw continuously with speed; sail cloth loses pressure progressively; windward and leeward telltales diagnose opposite trim errors; and the environment provides believable, performant motion and scale.

## Deliberate non-goals

- No 6-DOF wave/roll physics, collisions, grounding, damage, current, or sail-shape finite-element model.
- No new lesson/curriculum surface and no change to locked-sheet pedagogy.
- No external 3D assets or network dependencies.
- No mobile virtual sailing controls in this pass unless browser QA proves the existing surface unusable at the supported narrow breakpoint.

## Implementation units

### U1: Continuous helm input and physical yaw response

**Goal:** Remove press/release jerk and hidden rudder-memory behavior without making the boat twitchy.

**Files:** `src/render/controls.ts`, `src/render/renderParams.ts`, `src/render/__tests__/controls.test.ts`, `src/sim/forces.ts`, `src/sim/params.ts`, `src/sim/types.ts`, `src/sim/__tests__/steering.test.ts`.

**Approach:**

- Add a deterministic, acceleration-limited/critically damped rudder motion state behind `createControls`; preserve the simple pure input helper for sheet handling and compatibility.
- Stop folding centered-rudder moment into `helmTrim`; that accumulator should model only steady sail/heel balance.
- Replace the piecewise inner-20% helm hold with a continuous easing curve and reduce its authority.
- Model fore/aft lateral-resistance stations using local yaw flow so physical yaw damping grows continuously with boat speed. Retune inertia/rudder/damping only after relationship tests are green.

**Proof first:** Add continuity, release-decay, reversal, frame-rate, and turn-quality tests before production changes.

**Verification:** Focused control/steering tests plus the complete sim curriculum/regression suite.

### U2: Continuous per-sail flow feedback

**Goal:** Make luffing and stall progressive and expose the signals needed by cloth and telltales.

**Files:** `src/sim/types.ts`, `src/sim/forces.ts`, `src/sim/integrator.ts`, `src/sim/__tests__/rig.test.ts`, `src/render/boat/boatView.ts`, `src/render/boat/__tests__/boatView.test.ts`.

**Approach:** Add normalized under-trim/luff and over-trim/separation severities to each `SailForceResult`, derived from alpha and attachment. Keep force outputs continuous and symmetric. Use per-sail severity and apparent-wind strength to modulate cloth pressure, flutter, and spar shake without random or wall-clock state.

**Proof first:** Assert monotonic severity across low-alpha and post-stall bands, tack symmetry, low-wind silence, and progressive cloth fill.

**Verification:** Rig/foil/boat-view tests and deterministic full suite.

### U3: Diagnostic port/starboard telltales

**Goal:** Telltales should actually tell the sailor how to correct trim.

**Files:** `src/render/boat/proceduralSloop.ts`, `src/render/wind/sailTelltales.ts`, `src/render/wind/__tests__/sailTelltales.test.ts`, `src/render/renderParams.ts`.

**Approach:** Place paired port/starboard streamers on both sails and tag each with sail, side, and phase metadata. Resolve windward/leeward from the authoritative apparent-wind sign. Under-trim disturbs the windward yarn; over-trim/separation disturbs the leeward yarn; correct trim streams both with subtle independent motion; deep luff disturbs both. Smooth animation over `dt` and keep allocation-free updates.

**Proof first:** Main-only/jib-only, tack swap, under-trim, over-trim, correct-trim, smoothing, visibility, and disposal tests.

**Verification:** Focused telltale tests plus live browser observation while trimming through the full sheet range on both tacks.

### U4: Organic, performant islands and palms

**Goal:** Replace toy-like cone cays and flat frond fans with believable silhouettes and better draw-call discipline.

**Files:** `src/render/islands.ts` and a new focused render test if a stable structural seam is introduced.

**Approach:** Build deterministic irregular radial shoreline/terrain geometry with layered sand and vegetation, scattered rock/ground detail, and curved multi-segment palm crowns consolidated to one crown mesh per tree. Seat palms on the actual terrain profile and preserve shared materials/deterministic seeds.

**Evidence strategy:** Pure geometry helpers get structural tests where practical; final quality is browser-verified because topology silhouette, haze, and reflection are visual contracts.

**Verification:** Determinism/finite-bounds checks, build, and desktop/mobile screenshots with draw-call/performance observation.

### U5: UI integration and browser polish

**Goal:** Integrate the existing masthead true/apparent-wind work without losing teaching controls or responsive legibility.

**Files:** existing dirty files under `src/app/`, `src/index.css`, `src/onboarding/onboarding.css`, and related tests.

**Approach:** Preserve AWS/AWA readouts, restore access to the world-anchored true-wind layer, shorten/disable inappropriate angle transitions, prevent masthead overlap, add focus-visible/reduced-motion/safe-area rules where needed, and verify at desktop and narrow widths.

**Verification:** App tests, browser interaction at desktop and mobile widths, no overflow/overlap, and visible state agreement between toggles and scene.

## System-wide verification contract

1. `npm test` — all simulation, curriculum, render, app, and regression tests green.
2. `npm run lint` — no new lint violations.
3. `npm run build` — production TypeScript/Vite build succeeds.
4. Browser QA at desktop and narrow widths: steer/tap/release/reverse, tack through the eye, under-trim and over-trim each sail, toggle wind cues, inspect sail/telltale motion, orbit around the boat, and pass multiple islands.
5. Review the full diff against MCR-616; fix all in-scope actionable findings and record any true residuals in Linear.

## Risk review

- **Curriculum timing:** Physics retuning can break tack/drill thresholds. Relationship tests and full-suite runs gate every tuning change.
- **Sign conventions:** Body/Three/tack signs are a named regression class. New logic derives from existing `frame.apparent.angleRad` and tagged physical sides; tack-symmetry tests are mandatory.
- **Frame-rate dependence:** Control/telltale smoothing uses `dt` and is tested across step sizes.
- **GPU cost:** Richer scenery must reduce or hold draw calls, not multiply individual frond meshes.
- **Dirty-work preservation:** The six pre-existing HUD/onboarding edits stay in the branch and are reviewed/integrated, never discarded.

## Outcome

Implemented the full realism pass on the MCR-616 branch: critically damped canonical helm input, physical fore/aft yaw resistance, continuous per-sail luff/stall/attachment feedback, diagnostic paired telltales, deterministic sail and sea motion, organic deterministic islands and palms, and responsive true/apparent-wind HUD polish.

Verification completed with 59 test files / 563 tests passing, a successful production TypeScript/Vite build, zero lint errors, and no whitespace errors. Lint retains one pre-existing React hook dependency warning in `src/lessons/blocks/CheckpointBlock.tsx`. Live browser/WebGL visual QA was unavailable in this Codex runtime, so the PR records that limitation and the structural/performance tests that cover the render work.
