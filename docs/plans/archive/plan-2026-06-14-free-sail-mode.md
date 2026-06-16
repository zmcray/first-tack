---
Created: 2026-06-14
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-171
Linear Branch: zack/mcr-171-free-sail-mode
Task: Free sail mode — explicit sustainable default mode: relaunch/reset (recover from irons) + Free Sail framing
---

# feat: Free sail mode (MCR-171)

## Summary

Make the already-integrated experience an explicit, **sustainable** Free Sail mode: a **relaunch** control (HUD button + `R` key) that re-seeds the boat to the under-sail beam-reach start — recovering from the one way free sail can dead-end (stuck head-to-wind in irons with no steerageway) — plus a minimal **"Free Sail"** label naming the default landing experience. Open water, steady breeze, no objectives; the player just sails.

Stacks on MCR-170 (controls) → MCR-169 (wind) → MCR-168 (scene); branch cut from `zack/mcr-170-boat-controls-rudder-sheets`, PR targets it.

---

## Problem Frame

Free sail is **mostly already delivered** by the stacked work: the app opens on a seeded boat under sail (MCR-168 + seedSimulator), steerable with an auto-centering helm and sheet trim (MCR-170), with wind cues and a HUD (MCR-169), in open water with no objectives. The PRD scopes free sail as exactly that — "open water, steady breeze, no objectives, the fun engine and the default landing experience... trivial once physics, scene, wind viz, and controls exist." So this issue is small by design.

Two gaps keep it from being a *sustainable, named* mode:
1. **It can dead-end.** Turn head-to-wind and lose steerageway and the rudder loses authority (its moment scales with `u·|u|`), so you can't bear off — the boat sits in irons with no recovery. A "fun engine" you can get permanently stuck in isn't fun. A relaunch (re-seed to the moving beam-reach start) is the recovery.
2. **It isn't named.** Nothing tells the player this is "Free Sail" (the default landing experience the PRD calls out), and there's no explicit way to start over.

This plan adds exactly those two things and nothing more.

---

## Requirements

Traceable to the PRD "### Free sail mode" (origin: `~/Documents/Work/30_Projects/First-Tack/docs/strategy/2026-06-12-first-tack-v1-prd.md`) and Linear MCR-171.

- **R1 — Relaunch/reset.** A control (HUD button + `R` key) re-seeds the boat to the under-sail beam-reach start from any state — including stuck in irons — returning it moving and steerable. This is the sustainability mechanic for the fun loop.
- **R2 — Clean relaunch.** Relaunch drops any held keys (no carried-over steering), refreshes the HUD immediately, and leaks nothing (no orphaned rAF loop, listeners, or GPU resources) — it reuses the existing disposing rebuild path so the camera reseats cleanly on the reset boat.
- **R3 — Free Sail framing.** A minimal "Free Sail" label in the HUD names this as the default landing experience.
- **R4 — No objectives.** No scoring, win/lose, or goals — sailing is the activity.

**Success criteria:** `npm test` green, `tsc -b` clean, `npm run lint` clean, `npm run build` succeeds; from any state (notably in irons) the relaunch returns the boat sailing and steerable; the HUD shows the Free Sail label + relaunch control; no leaks after repeated relaunch. Screenshot/feel verification.

---

## Acceptance Criteria

Concrete, replacing the issue's "to be defined during build":

1. **AC1 — Relaunch recovers:** pressing `R` or the HUD **Relaunch** control, from any boat state (sail head-to-wind into irons first), re-seeds the boat to the moving beam-reach start; it is immediately under sail (speed > 0) and steerable.
2. **AC2 — Clean reset:** after relaunch, no key is stuck (held keys cleared), the HUD readouts refresh at once, and the camera reseats on the reset boat. Repeated relaunches leak no rAF loop, listeners, or GPU resources (the disposing rebuild path is reused, then the loop restarts exactly once).
3. **AC3 — Free Sail label:** the HUD shows a "Free Sail" mode label; the **Relaunch** button opts back into pointer events (like Logbook) over the otherwise click-through HUD.
4. **AC4 — Scope:** no objectives/scoring/win-lose, no M2 mode router/menu, no new physics, no new camera, no `src/sim` change.
5. **AC5 — Gates:** `npm test`, `tsc -b`, `npm run lint`, `npm run build` all green; browser-verified relaunch-from-irons + framing with a screenshot.

---

## Key Technical Decisions

- **KTD1 — Relaunch by re-seeding + reusing the rebuild path.** `relaunch()` clears held keys, reassigns `sim = createSeededSimulator()` and `controls = createControls(sim)`, then runs the **existing** `rebuild()` (stop loop → dispose scene → recreate scene from the now-reset live pose → `createLoop(sim, handles, controls)` → re-apply wind layers → start). *Rationale:* reuses proven, leak-safe teardown/rebuild wiring and cleanly reseeds the camera on the reset boat (createScene seeds the camera from `poseNow()`, which now reads the seed pose). The scene re-bake cost is acceptable for an infrequent, manual action. A keep-the-GPU-scene optimization is deferred.
- **KTD2 — No `src/sim` reset method.** Re-create the seeded simulator rather than adding a `Simulator.reset()`; the seed already encapsulates the "open under sail" start and the sim is recreated cheaply. *Rationale:* keeps the change in the render/app layer (consistent with MCR-169/170) and avoids touching the headless physics contract.
- **KTD3 — Keyboard `R` routed through the existing input path.** Add `R` to the SimCanvas `keydown` handler (guarded by the existing `shouldIgnoreKey`), calling `relaunch()` — not a new input system. *Rationale:* one input path; mirrors how steering keys are wired.
- **KTD4 — Framing is a label + a button, not a mode system.** A "Free Sail" HUD label and a Relaunch button (with an `onRelaunch` prop from SimCanvas). *Rationale:* names the default landing experience without building the M2 lessons/drills mode router (explicitly deferred by the PRD + `App.tsx`).

---

## Out of Scope / Scope Boundaries

In scope: the relaunch mechanic (R1/R2), the Free Sail label + relaunch control (R3), and confirming no objectives (R4).

**Explicit non-goals (kick-back rule — do not expand here):**
- **An M2 mode router / menu** (lessons, drills, mode switching) — `App.tsx` + the PRD defer these to M2+. Free Sail is the only mode now; do not build a switcher.
- **Objectives / scoring / win-lose / timers** — free sail has no rules.
- **New physics, new camera, or a `src/sim` reset API.**
- **Multiplayer, persistence, settings UI.**

### Deferred to Follow-Up Work
- Keep-the-GPU-scene relaunch optimization (reseed sim + camera without disposing/re-baking the scene) if the re-bake is ever perceptible.
- Capture the free-sail/relaunch lifecycle pattern with `/ce-compound` once landed.

---

## Implementation Units

This feature is integration + presentation; the substantive behavior it relies on (the seeded under-sail start) is already unit-tested in `src/render/__tests__/seedSimulator.test.ts`. The DOM/lifecycle wiring is not unit-testable here (jsdom is not installed — consistent with MCR-169/170), so its verification is the browser check; the seed guarantee carries the behavioral coverage.

### U1. Relaunch mechanism + `R` key
- **Goal:** Re-seed the boat to the under-sail start from any state, cleanly, via `R` and a callback the HUD can invoke.
- **Requirements:** R1, R2.
- **Dependencies:** none (builds on the existing SimCanvas lifecycle).
- **Files:** `src/app/SimCanvas.tsx`.
- **Approach:** Add a `relaunch()` inside the effect: `controls.clear()`; reassign `sim = createSeededSimulator()` and `controls = createControls(sim)` (the `let` bindings the HUD poll + key handlers close over); call the existing `rebuild()` (which now reseeds scene + camera from the reset pose and re-wires the loop with the new sim/controls); then `pushHud()` to refresh instantly. Add `KeyR` to the `onKeyDown` handler (after `shouldIgnoreKey`) → `relaunch()`. Expose `relaunch` to the render tree via a ref/state callback so the HUD Relaunch button (U2) can call it. Ensure `relaunch` is not double-bound and the loop restarts exactly once.
- **Patterns to follow:** the existing `rebuild()` re-wiring (reassign `let sim`/`controls`/`loop`; `applyWindLayers` on rebuild); the camera reseed via `poseNow()` in `createScene`; the `controls.clear()` + key-listener discipline from MCR-170.
- **Execution note:** wiring is browser-verified (no jsdom); rely on `seedSimulator.test.ts` for the under-sail guarantee.
- **Test scenarios:** `Test expectation: browser-verified` for the DOM relaunch wiring (jsdom absent). The behavioral guarantee it depends on — the seeded sim opens moving + heeled — is already covered by `seedSimulator.test.ts`. If any pure helper is extracted (e.g. a `relaunchSimulator()` factory), unit-test that it returns a moving, centered-helm sim.
- **Verification:** in the browser, sail into irons (head-to-wind, lose way), press `R` → the boat returns under sail and steerable; the camera reseats; no console errors; repeated relaunch is stable.

### U2. HUD Free Sail framing (label + Relaunch control)
- **Goal:** Name the mode and surface the relaunch control.
- **Requirements:** R3, R4.
- **Dependencies:** U1 (the `onRelaunch` callback).
- **Files:** `src/app/Hud.tsx`, `src/app/SimCanvas.tsx` (pass `onRelaunch`), `src/index.css`.
- **Approach:** Add a small "Free Sail" mode label to the HUD (near the wordmark/tagline) and a **Relaunch** button mirroring the existing `.hud-logbook` control (opts back into `pointer-events: auto` over the click-through HUD), wired to an `onRelaunch` prop SimCanvas passes (calling U1's `relaunch`). No objectives UI. Style with the existing HUD palette/classes.
- **Patterns to follow:** `.hud-logbook` button (pointer-events opt-in); the existing HUD prop-passing (`windLayers`/`onToggleLayer`); the coral/cream palette + `.hud-*` naming.
- **Execution note:** presentational; verified by screenshot.
- **Test scenarios:** `Test expectation: visual` (screenshot) — the Free Sail label renders and the Relaunch button is present + clickable. No new pure logic to unit-test.
- **Verification:** the HUD shows "Free Sail" + a working Relaunch button; clicking it re-seeds the boat (same as `R`); screenshot confirms framing reads cleanly and doesn't clutter.

---

## Risks & Mitigations

- **Relaunch leaks (double rAF, orphaned listeners, GPU).** Mitigation: reuse the existing disposing `rebuild()` (already StrictMode/context-loss hardened); restart the loop exactly once; clear held keys first. Verify repeated relaunch in the browser.
- **Camera swoop on relaunch.** Mitigation: KTD1 reseeds the camera via the rebuild path (createScene seeds from the reset pose), so the camera starts on the boat rather than swooping from afar.
- **Scope creep into an M2 mode system.** Mitigation: explicit non-goal; Free Sail is a label + relaunch, not a router.
- **Thin automated coverage.** Mitigation: the seed behavior is unit-tested; the wiring is browser-verified (jsdom absent — same posture as MCR-169/170; tracked in MCR-194).
- **Stacking on unmerged MCR-170/169/168.** Mitigation: branch from the MCR-170 branch, PR targets it; rebase/retarget down the chain as each merges.

---

## Sources & Research

- Origin PRD: `~/Documents/Work/30_Projects/First-Tack/docs/strategy/2026-06-12-first-tack-v1-prd.md` → "### Free sail mode" (deliberately minimal; "trivial once the 4 features exist").
- Codebase seams (built this session, fresh): `src/app/SimCanvas.tsx` (lifecycle, `rebuild()`, `sim`/`controls`/`loop` lets, key handlers, HUD feed), `src/render/seedSimulator.ts` (`createSeededSimulator`), `src/render/controls.ts` (`createControls`, `clear()`, `shouldIgnoreKey`), `src/app/Hud.tsx` + `src/index.css` (`.hud-logbook` opt-in control, prop-passing), `src/render/__tests__/seedSimulator.test.ts` (under-sail guarantee).
- `App.tsx` comment + PRD: lessons/tutor/modes compose "later (M2+)" — confirms no mode router now.

---

## Outcome

**Shipped** — merged to `main` via [PR #4](https://github.com/zmcray/first-tack/pull/4) (MCR-171). Retroactively archived 2026-06-15 (the build session predated the archive convention; moved out of the active plan dir so a no-arg build does not treat it as pending).
