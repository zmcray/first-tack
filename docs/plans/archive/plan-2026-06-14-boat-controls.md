---
Created: 2026-06-14
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-170
Linear Branch: zack/mcr-170-boat-controls-rudder-sheets
Task: Boat controls — keyboard/mouse rudder + sheet trim, auto-centering rudder, visible rudder indicator + sheet gauges
---

# feat: Boat controls (rudder + sheets) (MCR-170)

## Summary

Give the player real control of the boat: keyboard steering of the **rudder** (held = helm, releasing **auto-centers** toward neutral) and continuous **mainsheet + jib** trim, with a **visible HUD rudder indicator and sheet gauges**. Input flows strictly `keyboard → controls.update(dt) → sim.setControls → sim` — the headless sim stays the single authority; the renderer keeps reading the boat's pose off it. This replaces the temporary `demoDrive` auto-driver with real helm while preserving the "open already under sail" start.

Stacks on MCR-169 (wind viz) → MCR-168 (scene); the branch is cut from `zack/mcr-169-wind-visualization-layer` (MCR-170 also edits `src/app/SimCanvas.tsx`, so stacking avoids a conflict), and its PR targets the MCR-169 branch.

---

## Problem Frame

The 3D scene currently renders a boat driven by `demoDrive.ts` — a temporary auto-driver that pre-rolls a beam reach and then sails unsteered, slowly rounding up under modeled weather helm until it luffs (its own header flags this and names MCR-170 as the fix). Nothing responds to the player. Controls **are** the skill practice, and the PRD names them the project's **top usability risk** — clunky controls are the #1 complaint across competitor reviews. So this feature is judged on feel: the rudder must auto-center (you don't fight to hold center), and the helm + trim state must always be legible on the HUD.

The sim already exposes the full control contract (`Controls`, `setControls`, `maxRudderRad`); this is a presentational/input layer on top of it, in known territory. The risk is feel and the integration discipline (sim-authoritative, zero-alloc, framerate-independent, rebuild-surviving), not new architecture.

---

## Requirements

Traceable to the PRD "### Boat controls" (origin: `~/Documents/Work/30_Projects/First-Tack/docs/strategy/2026-06-12-first-tack-v1-prd.md`) and Linear MCR-170.

- **R1 — Rudder steering.** Keyboard turns the rudder to port/starboard while held; `+rudder` yaws the bow to starboard (the sim's sign convention), clamped to [−1, +1].
- **R2 — Auto-centering rudder.** With no steering key held, the rudder eases back toward 0 at a configured rate (a usability mitigation — you don't have to hold center). Convergence is exact (settles at 0, no jitter/overshoot).
- **R3 — Sheet trim.** Keyboard trims the mainsheet and jib continuously while held (sheet in / ease), clamped to [0, 1].
- **R4 — Visible indicators.** A HUD rudder position indicator (centered, shows helm side + amount) and mainsheet + jib trim gauges, all driven by real `sim.controls`.
- **R5 — Replace the demo driver.** Remove `demoDrive`; the boat still opens already under sail (seeded beam reach + pre-roll, never in irons) but is now steerable from the first frame.
- **R6 — Sim-authoritative, correct integration.** Input flows only through `sim.setControls`; control updates run before `sim.tick`, are framerate-independent (`rate * dt`), allocate nothing per frame, and survive the StrictMode double-mount + WebGL context-restore rebuild (like the wind-layer toggles).
- **R7 — Pure, tested control math.** The key→delta / auto-center / trim / clamp math is a pure function, unit-tested headlessly; the DOM event wiring stays thin in `SimCanvas`.

**Success criteria:** `npm test` green, `tsc -b` clean, `npm run lint` clean; the boat visibly responds to steering + trim, the rudder auto-centers on release, the HUD indicators track the controls, and the boat no longer rounds up unattended once steered. Screenshot verification per the project's visual-fidelity bar.

---

## Acceptance Criteria

Concrete, replacing the issue's "to be defined during build":

1. **AC1 — Steering:** holding the port/starboard key drives `sim.controls.rudder` toward ∓1/±1 at the configured rate; `+rudder` yaws the bow to starboard and deflects the rudder blade to starboard (verified end-to-end: input → setControls → moment → `boatView` blade). Rudder never leaves [−1, +1].
2. **AC2 — Auto-center:** releasing all steering keys eases the rudder toward 0 at the configured rate and settles **exactly** at 0 (no residual ±epsilon, no overshoot past 0).
3. **AC3 — Trim:** holding the main/jib trim keys moves `mainSheet`/`jibSheet` continuously within [0, 1]; releasing holds the current trim (sheets do not auto-center).
4. **AC4 — Indicators:** the HUD shows a centered rudder bar reflecting `sim.controls.rudder` (−1..+1) and main + jib gauges reflecting their sheet values, updated on the existing decoupled HUD cadence.
5. **AC5 — Under sail:** on load the boat is already sailing (speed > 0, heeled — the seed's pre-roll), and `demoDrive.ts` no longer exists; steering it prevents the unattended round-up.
6. **AC6 — Integration discipline:** `controls.update(dt)` runs before `sim.tick(dt)`, uses `rate * dt`, allocates nothing per frame, and pushes only through `sim.setControls`. After a StrictMode double-mount and a simulated context-restore rebuild, steering still works and in-flight trim is preserved (no double listeners, no dead-scene writes).
7. **AC7 — Tests:** pure control math is unit-tested (held-key ramp, auto-center exact convergence, clamping at both bounds, framerate-independence across two dt values); the seed module is tested (pre-rolled sim has speed > 0 and non-zero heel).
8. **AC8 — Gates:** `npm test`, `tsc -b`, `npm run lint` green; browser-verified steering + trim + auto-center with a screenshot.
9. **AC9 — Scope:** no progressive control unlocking (MCR-180), no autopilot/heading-hold or weather-helm auto-balancing, no avatar/crew control, no mouse steering, no `src/sim` physics changes.

---

## Key Technical Decisions

- **KTD1 — Pure control math + thin DOM wiring.** A pure `applyControlInput(current: Controls, pressed: Set<string>, dt, rates): Controls` computes the next control state (rudder ramps toward the held direction or eases to 0; sheets trim; clamp rudder to [−1,1] and sheets to [0,1]). It mirrors `toggleWindLayer` — pure, no DOM, unit-tested. *Rationale:* keeps the feel logic testable headlessly (jsdom is not installed) and the keyboard plumbing trivial.
- **KTD2 — A rebuild-surviving controls handle.** `createControls(sim): ControlsHandle` owns the pressed-key set and exposes `press(key)`, `release(key)`, `clear()`, and `update(dt)` (which calls `applyControlInput` then `sim.setControls`). It is created **once** in `SimCanvas` (like `sim`), so it survives the context-restore rebuild; `createLoop` takes it as a parameter and calls `update(dt)` before `sim.tick`. *Rationale:* the loop is recreated on rebuild but the input intent must persist; mirrors how `sim` and the windViz layer state survive.
- **KTD3 — Auto-center to neutral, not autopilot.** The rudder eases to 0 on release; the player counters weather helm by steering. *Rationale:* the PRD scopes "auto-centering rudder," and managing weather helm is the skill being taught — a heading-hold autopilot would both exceed scope and undercut the pedagogy. Noted as out-of-scope.
- **KTD4 — Keyboard is the control scheme; mouse stays the camera.** Steering + trim are keyboard; the existing pointer-drag/wheel remain camera orbit/zoom. *Rationale:* pointer-drag is already the camera, so mouse steering would collide; keyboard fully delivers "control the boat." Mouse steering is deferred (needs a non-conflicting design). Listeners attach to `window` (sailing keys aren't canvas-focused).
- **KTD5 — Control-feel tunables in `RENDER_PARAMS.controls`; physics clamp from the sim.** New rates (rudder slew-per-sec when held, auto-center-per-sec toward 0, sheet-trim-per-sec) live in `renderParams.ts` (render/UX concern, plain data). The rudder's physical limit stays `sim.params.maxRudderRad`; control space is the normalized [−1,1]. *Rationale:* the sim owns physics constants only; input feel is a render concern (the MCR-169 precedent).
- **KTD6 — Replace `demoDrive` with a permanent seed module.** `git mv` it to `src/render/seedSimulator.ts` (e.g. `createSeededSimulator()`): same beam-reach seed + pre-roll, drop the "TEMPORARY / delete me" header, add a seed test. *Rationale:* the temporary *driver* is gone (its job — being unsteerable — is what MCR-170 removes), but the genuinely-needed "open under sail" seed is data worth keeping as a named, tested module rather than inlined into the component.

---

## Out of Scope / Scope Boundaries

In scope: keyboard rudder + sheet control, auto-centering rudder, HUD rudder indicator + sheet gauges, demoDrive→seed replacement, and the wiring/tests above.

**Explicit non-goals (kick-back rule — do not expand here):**
- **Progressive control unlocking** (lesson N unlocks control N) — separate deferred issue MCR-180 (M2).
- **Autopilot / heading-hold / weather-helm auto-balancing** — the player manages weather helm by steering (KTD3).
- **Mouse steering** — pointer-drag is the camera; deferred pending a non-conflicting design (KTD4).
- **Avatar / crew control** — "control the boat, not an avatar" (PRD).
- **Any `src/sim` physics change** — `Controls`, `setControls`, params, and the force model are inputs, not editable here.

### Deferred to Follow-Up Work
- Mouse/gamepad/touch control schemes (touch is a PRD kill, but mouse may revisit).
- Capture controls patterns (sign convention end-to-end, control-state survival, auto-center) with `/ce-compound` once landed — `docs/solutions/` does not yet exist.
- Optional: a `## Controls` section in `src/sim/README.md` documenting helm balance / weather helm.

---

## High-Level Technical Design

Per-frame flow (inside the existing `loop.ts` rAF tick):

```
keydown/keyup (window, in SimCanvas)  ──▶ controls.press(key) / release(key)   # mutate pressed-key set
                                                      │
rAF frame(now):                                       ▼
  dt = clamp((now-last)/1000, MAX_FRAME_DT)
  controls.update(dt):                                # NEW — runs BEFORE sim.tick
      next = applyControlInput(sim.controls, pressed, dt, RENDER_PARAMS.controls)   # pure
      sim.setControls(next)                           # the one write path
  sim.tick(dt)                                        # consumes the fresh controls
  boatView.update(sim.state, sim.frame(), sim.controls, sim.params.maxRudderRad)    # blade follows controls.rudder
  water / windViz / cameraRig update → render
```

Rebuild survival (mirrors the windViz toggle pattern):

```
SimCanvas effect:
  sim       = createSeededSimulator()   # once; survives rebuild
  controls  = createControls(sim)       # once; survives rebuild — holds the pressed-key intent
  window.addEventListener('keydown'/'keyup', → controls.press/release)   # torn down in cleanup
  let handles = createScene(...);  let loop = createLoop(sim, handles, controls)
  rebuild(): loop.stop(); handles.dispose(); handles = createScene(...); loop = createLoop(sim, handles, controls); loop.start()
             # controls + sim are NOT recreated, so in-flight steering/trim persists
  cleanup(): remove key listeners; controls.clear(); handles.dispose()
```

Control update (directional guidance, not final code): rudder moves toward `+1`/`−1` while a steer key is held, else eases toward `0` by `autoCenterPerSec * dt` without crossing 0; sheets move by `trimPerSec * dt` while their keys are held; all results clamped.

---

## Implementation Units

Test-first throughout (flow:standard): write the failing test before the implementation for each feature-bearing unit. Pure math (U2) and the seed (U4) are unit-tested headlessly; the controls handle (U3) is tested with the sim step-script idiom (`src/sim/__tests__/determinism.test.ts`).

### U1. Control tunables + key bindings
- **Goal:** Add the control-feel tunables and the key→action binding map.
- **Requirements:** R1, R2, R3 (config foundation).
- **Dependencies:** none.
- **Files:** `src/render/renderParams.ts`, `src/render/controls.ts` (new — the binding map + types live with the control module).
- **Approach:** Add `RENDER_PARAMS.controls` { `rudderSlewPerSec`, `rudderAutoCenterPerSec`, `sheetTrimPerSec` } (rates in control-units/sec). Define a binding map from key codes to actions (rudder-port, rudder-starboard, main-in, main-ease, jib-in, jib-ease). Proposed keys: rudder = `A`/`ArrowLeft` (port) and `D`/`ArrowRight` (starboard); mainsheet = `W` (in) / `S` (ease); jib = `E` (in) / `Q` (ease). Plain data; no `three` import in renderParams.
- **Patterns to follow:** `RENDER_PARAMS` block structure; `WIND_LAYERS` binding-list style in `windToggles.ts`.
- **Test scenarios:** `Test expectation: none -- pure config + a static binding map` (the map's coverage is exercised by U2/U3 tests).
- **Verification:** params/bindings importable; `tsc` clean.

### U2. Pure control-update math
- **Goal:** The pure function that turns held keys + dt + current controls into the next controls.
- **Requirements:** R1, R2, R3, R7.
- **Dependencies:** U1.
- **Files:** `src/render/controls.ts`, `src/render/__tests__/controls.test.ts`.
- **Approach:** `applyControlInput(current, pressed, dt, rates)`: resolve which actions are active from the binding map; rudder = toward +1 (starboard held) / −1 (port held) by `rudderSlewPerSec * dt`, else ease toward 0 by `rudderAutoCenterPerSec * dt` **without crossing 0** (snap to 0 when within a step); main/jib sheets move by `sheetTrimPerSec * dt` per their keys; clamp rudder to [−1,1] and sheets to [0,1] (reuse `clamp` from `src/sim/vec.ts`). Pure; returns a new `Controls`.
- **Patterns to follow:** `toggleWindLayer` (pure reducer); `frameAdapter` test rigor (`toBeCloseTo`, `Object.is(x, 0)` for exact-zero).
- **Test scenarios:**
  - Holding starboard for one step increases rudder by `rudderSlewPerSec * dt`; holding past 1 clamps at exactly 1; port symmetric to −1.
  - No keys: rudder at +0.5 eases toward 0 by the auto-center step; repeated steps converge and **settle exactly at 0** (`Object.is(result.rudder, 0)` once within a step — no overshoot to a small negative).
  - Both port+starboard held simultaneously: net rudder input is zero (cancels) — assert no movement or a defined precedence.
  - Mainsheet trim-in from 0.5 increases by `sheetTrimPerSec * dt`, clamps at 1; ease symmetric to 0; jib independent of main.
  - Framerate-independence: applying one step of `dt=1/30` ≈ two steps of `dt=1/60` for the same held key (within tolerance).
  - Sheets do NOT auto-center (no keys → sheets unchanged).
- **Verification:** all control-math tests pass; function is pure (no DOM, no sim import beyond `clamp`/types).

### U3. Controls handle (input intent → sim)
- **Goal:** The stateful handle that holds pressed keys and applies input to the sim each frame.
- **Requirements:** R6, R7.
- **Dependencies:** U2.
- **Files:** `src/render/controls.ts`, `src/render/__tests__/controls.test.ts`.
- **Approach:** `createControls(sim): ControlsHandle` with a `Set<string>` of pressed keys; `press(key)`/`release(key)`/`clear()` mutate it; `update(dt)` computes `applyControlInput(sim.controls, pressed, dt, rates)` and calls `sim.setControls(next)`. Allocate the set + any scratch once; `update` allocates nothing beyond the returned controls object (acceptable — small, once per frame; document the choice).
- **Patterns to follow:** the `sim`-survives-rebuild lifecycle; `update(dt)` shape of `boatView`/`windViz`.
- **Test scenarios:**
  - Step-script (determinism-style): create a real `Simulator`, `press('KeyD')`, call `update(1/60)` N times → `sim.controls.rudder` increased and the boat yaws to starboard after `stepN`; `release` then `update` N times → rudder returns to 0.
  - `clear()` empties the pressed set so a subsequent `update` only auto-centers.
  - `press` then `release` of the same key leaves no residual steering.
- **Verification:** holding a key steers a real sim; releasing auto-centers; no bypass of `setControls` (boatView blade follows).

### U4. Seed module (replace demoDrive)
- **Goal:** Replace the temporary auto-driver with a permanent, tested "open under sail" seed.
- **Requirements:** R5.
- **Dependencies:** none (independent; sequenced before U5 wiring).
- **Files:** `src/render/seedSimulator.ts` (renamed from `src/render/demoDrive.ts`), `src/render/__tests__/seedSimulator.test.ts`, `src/app/SimCanvas.tsx` (import swap).
- **Approach:** `git mv demoDrive.ts seedSimulator.ts`; export `createSeededSimulator(): Simulator` with the same beam-reach seed (`heading π/2`, wind from north, sheets ~0.5) + pre-roll; drop the "TEMPORARY / DELETED at MCR-170" header and the "no steering rounds up" caveat (controls now fix it); keep the "open under sail" rationale. Update `SimCanvas` import + call site.
- **Patterns to follow:** the existing `createDemoSimulator` body; sim test idioms.
- **Test scenarios:**
  - The seeded simulator, immediately after construction, has `speed > 0` (pre-rolled, not in irons) and non-zero `heel`.
  - Heading is the seeded beam reach (≈ π/2) at t0.
- **Verification:** scene opens already sailing; `demoDrive.ts` no longer exists; no other importer references it.

### U5. Loop + SimCanvas input wiring
- **Goal:** Drive controls each frame and wire keyboard input, surviving the rebuild.
- **Requirements:** R1, R2, R3, R6.
- **Dependencies:** U3, U4.
- **Files:** `src/render/loop.ts`, `src/app/SimCanvas.tsx`.
- **Approach:** `createLoop(sim, handles, controls)` — add the controls param; call `controls.update(dt)` immediately **before** `sim.tick(dt)`. In `SimCanvas`: create `controls = createControls(sim)` once (alongside `sim`); add `window` `keydown`/`keyup` listeners that call `controls.press(e.code)`/`release(e.code)` (guard against key-repeat duplicates via the Set; ignore modifier-combos); pass `controls` into both `createLoop` calls (initial + `rebuild`); remove all listeners + `controls.clear()` in cleanup; delete the "Sailing controls ... deliberately absent" comment. Confirm the rudder visual sign end-to-end (the `boatView.ts` "final confirm when controls land" note) — fix in `frameAdapter`/`boatView` with a test only if inverted.
- **Patterns to follow:** the camera pointer/wheel listener lifecycle; the `applyWindLayers`/ref rebuild-survival pattern; zero-alloc loop.
- **Test scenarios:** `Test expectation: integration via browser` for the DOM wiring (jsdom absent — consistent with SimCanvas having no unit test); the behavioral guarantees are covered by U3's step-script. Note any residual (e.g. a jsdom lifecycle test) per the MCR-169 precedent.
- **Verification:** in the browser, keys steer + trim the boat, the rudder auto-centers on release, and a context-restore rebuild keeps steering working; no double rAF under StrictMode.

### U6. HUD rudder indicator + sheet gauges
- **Goal:** Make helm + trim legible on the HUD.
- **Requirements:** R4.
- **Dependencies:** U3/U5 (so the values move), U1.
- **Files:** `src/app/Hud.tsx`, `src/app/SimCanvas.tsx` (extend the HUD feed), `src/index.css`.
- **Approach:** Extend `HudModel` with `rudder` (−1..+1) and `jibEasePct`; in `pushHud`, map `rudder: sim.controls.rudder` and `jibEasePct: (1 - sim.controls.jibSheet) * 100` (mirroring the existing `mainEasePct`). Render a centered rudder position bar (fill left/right of center proportional to helm) + main and jib trim gauges. Display-only — the HUD stays `pointer-events:none` (no opt-in needed). Style with new `.hud-*` classes in the coral accent palette, mirroring `.hud-trim`.
- **Patterns to follow:** the existing `mainEasePct` readout + `.hud-trim`; the decoupled 120 ms HUD cadence; the coral palette.
- **Test scenarios:** `Test expectation: visual` (screenshot) for the indicator rendering; if a pure value-mapping helper is extracted (e.g. rudder→bar fraction), unit-test its endpoints (−1 → full port, 0 → centered, +1 → full starboard).
- **Verification:** the rudder bar tracks steering and recenters on release; main/jib gauges reflect trim; screenshot confirms legibility.

---

## Risks & Mitigations

- **Control feel (the named top usability risk).** Mitigation: auto-centering rudder + visible indicators (R2/R4); rates exposed in `RENDER_PARAMS.controls` for fast tuning; browser feel-check before PR.
- **Rudder sign error (the project's named bug class).** Mitigation: confirm `+rudder → bow to starboard → blade to starboard` end-to-end in U5; any sign fix goes in `frameAdapter`/`boatView` with a test, never inline.
- **Rebuild/StrictMode regressions** (double listeners, dead-scene writes, lost trim). Mitigation: create `controls` once like `sim`; tear down listeners in cleanup; `controls.clear()` on unmount; pass the stable handle into the recreated loop.
- **Framerate dependence / per-frame alloc.** Mitigation: `rate * dt` math (tested across two dt values); preallocate; `update` before `sim.tick`.
- **Auto-center jitter.** Mitigation: snap-to-zero within a step (exact-0 convergence test).
- **Stacking on unmerged MCR-169/168.** Mitigation: branch from the MCR-169 branch, PR targets it; rebase/retarget down the chain as each merges.

---

## Sources & Research

- Origin PRD: `~/Documents/Work/30_Projects/First-Tack/docs/strategy/2026-06-12-first-tack-v1-prd.md` → "### Boat controls".
- Codebase seams: `src/sim/types.ts` (`Controls` ranges/signs), `src/sim/index.ts` (`setControls`, `controls`, `params`), `src/sim/params.ts` (`maxRudderRad`, boom min/max; no input rates exist), `src/sim/vec.ts` (`clamp`), `src/render/loop.ts` (frame sequence, zero-alloc), `src/render/demoDrive.ts` (temporary seed to rename), `src/render/boat/boatView.ts` (rudder blade map + sign-confirm note), `src/app/SimCanvas.tsx` (effect/input/rebuild/HUD feed), `src/app/Hud.tsx` + `src/index.css` (HUD), `src/app/windToggles.ts` + tests (pure-helper + thin-wrapper template), `src/sim/__tests__/determinism.test.ts` (control step-script idiom).
- Institutional learnings (code comments + MCR-167/168/169 history; `docs/solutions/` does not yet exist): "one frame, one truth" / sim-authoritative; rudder sign + weather-helm round-up; demoDrive is temporary and MCR-170 deletes it; StrictMode + context-restore rebuild survival; zero-alloc + `rate*dt`; sim constants are the single source of truth.

---

## Outcome

**Shipped** — merged to `main` via [PR #3](https://github.com/zmcray/first-tack/pull/3) (MCR-170). Retroactively archived 2026-06-15 (the build session predated the archive convention; moved out of the active plan dir so a no-arg build does not treat it as pending).
