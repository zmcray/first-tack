---
Created: 2026-06-15
Flow: design
Linear Project: First Tack
Linear Issue: MCR-172
Linear Branch: zack/mcr-172-drill-system
Task: Drill system — sub-skill drills with physics-derived pass/fail + task-gap-action debrief
---

# feat: Drill system (MCR-172)

> **Revision note (2026-06-15):** hardened after `/plan-eng-review` + Codex outside voice. Folded: **per-fixed-step (60 Hz) evaluation** via an `onStep` seam on `createSimulator` (the 120 ms HUD poll misses fast gate crossings); **oriented, swept-segment gate geometry** with a one-shot debounce; a **post-maneuver "controlled" window** (the raw `tack_complete`/`jibe_complete` events are bare TWA sign-flips, not "good maneuver" signals); the **jibe drill is now gate-based** binding `jibe-through-gate` (unifies the criteria, fixes the sub-skill mismatch); **sim-world `Vec2` markers** adapted to render via `frameAdapter`; an **enriched, attempt-latched result shape**; **router-by-`DrillRef.id`-first**; and sharpened honesty that v1's lesson CTAs light up nothing without a deferred repoint.

## Summary

Build the **drill system**: focused sub-skill exercises that grade **pass/fail purely from the physics sim** — boat state sampled on **every fixed physics step (60 Hz)** plus telemetry events, never scripted waypoints — with **visible pass criteria** during the attempt and a **task-gap-action debrief** after it. v1 ships the engine + **three drills** — hold a close haul, tack through a gate, jibe through a gate — reachable from a standalone drill surface and (generically) from lesson drill CTAs. Each attempt persists a minimal, additive, attempt-latched drill-result for MCR-176/178.

This is `flow:design` because the **drill-definition contract**, the **pure evaluation model**, the **per-step sim seam**, and the **persisted drill-result shape** are hard to reverse once content and downstream issues (MCR-176, MCR-178) bind to them.

## Problem Frame

The sim, render, controls, and free-sail mode all ship (MCR-167–171); lessons reference drills via a `DrillRef` CTA that today just drops the learner into free sail (`DrillLinkBlock` is a stub). The PRD's transfer claim — "transfer comes from drill design, not fidelity" — needs *graded* practice: a learner is given one sub-skill, sees the pass criteria, sails it, and gets a debrief that names the gap. The sim already exposes boat position, point-of-sail, and `tack_complete`/`jibe_complete`/`no_go_entry` events — but those events are raw TWA sign-flips (a stalled flop fires one too), so grading reads the sim *and judges control*; it never scripts a path.

---

## Requirements

### Engine & contract

- R1. A drill is DATA: id, sub-skill, title, objective, scenario (initial boat state + wind + sim-world markers), visible pass criteria, a declarative evaluation spec, and a time limit.
- R2. Pass/fail is derived purely from boat state sampled on **every fixed physics step (sim time)** plus telemetry events — never scripted waypoints or wall-clock.
- R3. The evaluator is a pure module/reducer over a per-step sample/event stream — node-testable without the renderer or jsdom.
- R4. v1 ships three drills — hold a close haul, tack through a gate, jibe through a gate — each binding an existing `SubSkillId` (`hold-close-hauled`, `tack-through-gate`, `jibe-through-gate`); no `SubSkillId` change is needed.

### Runner & feedback

- R5. A drill runner mounts the sim with the drill's scenario, renders its markers, shows the live visible pass criteria, and detects pass / fail / timeout exactly once per attempt.
- R6. After each attempt a debrief presents **task-gap-action**: what was asked, the specific gap (from the evaluator's typed gap code), and what to try next.
- R7. The learner can retry from the debrief; the criteria are visible and fair before and during the attempt.

### Surface & persistence

- R8. Drills are reachable from a standalone drill surface (`?view=drills` catalog) and through a generic lesson→drill router (route by `DrillRef.id`, then sub-skill; a ref with no built drill falls back to free-sail). In v1 the standalone catalog is the live drill home; the lesson CTAs fall back until their drills exist or are re-pointed (deferred).
- R9. Each completed attempt persists a minimal, additive, attempt-identified drill-result (drill id, sub-skill, passed, sim-elapsed, gap, criteria version, attempt id, timestamp) to its own localStorage key; the lesson `Progress` schema and `PROGRESS_VERSION` are untouched.

---

## Key Technical Decisions

- KTD-1. **Drills are content; the engine is generic** (mirrors `checkpoint.ts` / `tutor.ts`). A `Drill` carries a declarative `DrillCriteria`; one pure evaluator interprets any drill. New drills are data, not engine code.
- KTD-2. **The evaluator is fed on every fixed physics step.** Add an optional `onStep(state, frame)` to `createSimulator`, invoked inside `advance()` right after `telemetry.update` (so it sees each 60 Hz step with the frame that drove it, in sim time). The drill runner passes its evaluator-feeder there; `createLoop`/`SimCanvas`/free-sail pass nothing. This is the only placement that grades at physics resolution — a hook at the rAF loop level would fire once per frame and miss fast crossings (the rejected 120 ms-HUD approach).
- KTD-3. **Read the sim, don't script the path** (R2; mirrors `scoreCheckpoint`). Two criteria: `hold-band` watches `pointOfSail(twa)` and accumulates continuous sim-time in the target band; `cross-gate` is a **swept-segment** test of the boat's per-step path against an **oriented** gate (two sim-world points + a required crossing direction), gated on the matching maneuver event. Both maneuver drills (tack, jibe) are gate-based — one criterion, parameterized by `afterManeuver`.
- KTD-4. **Maneuver grading uses a post-event "controlled" window.** A `tack_complete`/`jibe_complete` is a bare TWA sign-flip (a stalled flop or by-the-lee crossing fires it too). The evaluator counts a maneuver only when the K steps after it stay controlled — speed ≥ threshold, no `luff`/`no_go` entry, and a settled sailing point of sail; otherwise it emits a gap (`stalled-in-the-turn`, `tried-to-tack-not-jibe`). This is what makes "jibe *safely*" real.
- KTD-5. **The evaluator emits a typed `gap` code, not a score** (R6). On fail/timeout it returns the specific gap (`drifted-to-no-go`, `crossed-without-maneuvering`, `maneuvered-but-missed-gate`, `wrong-gate-direction`, `tried-to-tack-not-jibe`, `stalled-in-the-turn`, `timed-out`). The debrief maps gap → authored task-gap-action copy (copy stays data).
- KTD-6. **One graded outcome per attempt (terminal latch).** Because the evaluator is fed both per-step samples and events, and the runner remounts under StrictMode, the reducer latches the first terminal status (passed/failed) and ignores later inputs; the runner records exactly one `DrillResult` per attempt id. Retry starts a fresh attempt id.
- KTD-7. **Markers + gates are sim-world `Vec2` in the data; render adapts.** The `Drill` scenario carries marker/gate positions in sim-world 2D (the frame the evaluator reads the boat `pos` in). The runner adapts them to Three.js via the existing `frameAdapter` (`simPositionToThree`) and renders them with the `buoys.ts` mesh vocabulary. The evaluator never touches render coordinates.
- KTD-8. **Drill results persist in their own additive, versioned store** (`src/drills/results.ts`) — a pure reducer + injectable storage/clock mirroring `lessons/progress.ts`, under `first-tack:drills:*`, gated by `DRILLS_VERSION`. The result carries `attemptId` + the drill's `criteriaVersion` so a later retuning (hold seconds, gate placement) doesn't make old results indistinguishable. `Progress`/`PROGRESS_VERSION` are untouched.
- KTD-9. **The runner is a thin imperative shell over the existing sim/render lifecycle** (mirrors `SimCanvas`: `createSimulator` seeded to the scenario + `onStep`, `createScene`, `createLoop`, marker meshes, HUD-cadence poll for *display only*). The pure evaluator carries the grading; no jsdom — verified live. StrictMode double-mount + context-loss rebuild are handled the `SimCanvas` way, and the terminal latch (KTD-6) makes double-feeding harmless.
- KTD-10. **Lesson→drill routing is by `DrillRef.id` first, sub-skill fallback** (a `DrillRef` carries both). A ref with no built drill keeps today's free-sail behavior. No shipped lesson content is re-pointed in v1.

---

## High-Level Technical Design

The drill lifecycle (the runner's state machine):

```mermaid
stateDiagram-v2
  [*] --> Briefing
  Briefing --> Running: Start (sim seeded to scenario, fresh attemptId)
  Running --> Passed: criteria met
  Running --> Failed: fail condition / time limit
  Passed --> Debrief: record one DrillResult (latched)
  Failed --> Debrief: record one DrillResult (latched)
  Debrief --> Briefing: Retry (re-seed, new attemptId)
  Debrief --> [*]: Exit (catalog / lesson / free-sail)
```

Per-fixed-step data flow — the sim feeds a pure evaluator; the runner only wires it:

```mermaid
flowchart TB
  A["sim.advance() — per fixed 60Hz step"] --> TU[telemetry.update emits SimEvents]
  A --> OS["onStep(state, frame) — NEW seam"]
  OS --> SP[DrillSample: t, twa, pointOfSail, pos, speed, luffing]
  TU --> EV[SimEvent: tack_complete / jibe_complete / no_go_entry]
  SP --> E["drillEvalReducer(criteria, input, prev) — PURE, latched"]
  EV --> E
  E --> ST{terminal?}
  ST -->|running| LC[update live criteria HUD]
  ST -->|passed/failed + gap| R[record one DrillResult + task-gap-action debrief]
```

Directional contract sketch (shapes, not final signatures):

```text
Vec2 = { x: number; y: number }                  // sim-world 2D (same frame as boat.pos)
Gate = { a: Vec2; b: Vec2; cross: 'a-to-b' | 'b-to-a' }   // oriented: required crossing direction
Marker = { kind: 'gate' | 'mark'; ... Vec2 points }

DrillCriteria =
  | { kind: 'hold-band';  band: PointOfSail; seconds: number; failOn: PointOfSail[] }   // hold a close haul
  | { kind: 'cross-gate'; gate: Gate; afterManeuver: 'tack' | 'jibe';                   // tack/jibe through a gate
      controlledSteps: number; minSpeed: number }

DrillStatus = 'briefing' | 'running' | 'passed' | 'failed'
GapCode     = 'timed-out' | 'drifted-to-no-go' | 'crossed-without-maneuvering'
            | 'maneuvered-but-missed-gate' | 'wrong-gate-direction' | 'tried-to-tack-not-jibe' | 'stalled-in-the-turn'
DrillSample = { t; twa; pointOfSail; pos: Vec2; speed; luffing }     // one per fixed step
DrillResult = { drillId; subSkill; passed; simElapsedS; gap?; criteriaVersion; attemptId; at /* epoch */ }

drillEvalReducer(criteria, input: DrillSample | SimEvent, prev) -> { status; gap?; progress? }  // latches terminal
```

---

## Output Structure

```text
src/drills/
  schema.ts            U1  Drill / Gate / Marker / DrillCriteria / DrillResult / DrillStatus / GapCode
  evaluator.ts         U3  pure drillEvalReducer: hold-band, swept oriented gate, controlled window, latch
  content.ts           U4  the 3 v1 drill definitions + DRILLS list
  validate.ts          U4  drill-definition guards (gate orientation, markers, criteria/copy completeness)
  results.ts           U5  pure results reducer + injectable load/save (mirrors lessons/progress.ts)
  DrillRunner.tsx      U6  thin shell: sim scenario + onStep feed + markers + evaluator + live HUD + debrief
  DrillDebrief.tsx     U6  task-gap-action debrief view
  DrillCatalog.tsx     U7  standalone drill list
  markers.ts           U6  Three.js gate/mark meshes via frameAdapter (mirrors render/buoys.ts)
  drills.css           U6/U7 surface styling
  __tests__/           U3/U4/U5 evaluator, validate, content, results tests
src/sim/index.ts       U2  + optional onStep(state, frame) seam in advance()
```

---

## Implementation Units

### U1. Drill contract + vertical-slice one drill

- **Goal:** Settle the drill-definition + result contract (oriented gate, sim-world markers, criteria union, enriched result) and prove it on hold-a-close-haul.
- **Requirements:** R1, R4, R9.
- **Dependencies:** none.
- **Files:** `src/drills/schema.ts`; (slice authored in `src/drills/content.ts` under U4).
- **Approach:** Define `Vec2` (or reuse a sim vector type), `Gate` (two sim-world points + a `cross` direction), `Marker`, the `DrillCriteria` tagged union (`hold-band` with `failOn` bands; `cross-gate` with `afterManeuver` + `controlledSteps` + `minSpeed`), `DrillScenario` (`initial: Partial<BoatState>`, `env`, `markers`), `Drill` (+ `criteriaVersion`, `timeLimitS`, `passText`, `gapText: Record<GapCode,string>`), `DrillStatus`, `GapCode`, `DrillResult` (incl. `attemptId`, `criteriaVersion`). `subSkill` is the existing `SubSkillId` (type-only import); the 3 v1 drills bind existing members — no union change. Honor `erasableSyntaxOnly` / `verbatimModuleSyntax` / ID-stability.
- **Patterns to follow:** the literal-union data-contract style of `src/lessons/schema.ts`; `BoatState`/`PointOfSail` from `src/sim`.
- **Test scenarios:** `Test expectation: none (type-only)` — exercised by U4's content/validate test.
- **Verification:** `tsc -b` clean; the hold-close-haul definition type-checks.

### U2. Per-fixed-step `onStep` seam on the simulator

- **Goal:** Expose every fixed physics step so the drill evaluator grades at 60 Hz (the blocker the HUD poll can't solve).
- **Requirements:** R2, R3, KTD-2.
- **Dependencies:** none.
- **Files:** `src/sim/index.ts`; `src/sim/__tests__/onStep.test.ts` (or extend an existing sim test).
- **Approach:** Add an optional `onStep?: (state: BoatState, frame: SimFrame) => void` to `SimulatorOptions`, invoked inside `advance()` immediately after `telemetry.update`, once per fixed step, with the post-step state and the frame that drove it. Default undefined (free-sail/`SimCanvas` unaffected). Pure addition — no behavior change when absent.
- **Execution note:** Test-first.
- **Patterns to follow:** the existing `advance()` + `telemetry.update` call site in `src/sim/index.ts`.
- **Test scenarios:**
  - `stepN(5)` with an `onStep` spy calls it exactly 5 times, in order, with monotonically increasing `state.t`.
  - `tick(dt)` spanning N fixed steps calls `onStep` N times (one per fixed step, not once per tick).
  - A simulator with no `onStep` behaves identically to before (telemetry + readouts unchanged).
- **Verification:** the sim test suite green; existing sim/render tests unaffected.

### U3. Pure drill evaluator

- **Goal:** The pass/fail engine — a pure, latched reducer interpreting any `DrillCriteria` against a per-step sample/event stream.
- **Requirements:** R2, R3, R4, KTD-3, KTD-4, KTD-5, KTD-6.
- **Dependencies:** U1.
- **Files:** `src/drills/evaluator.ts`; `src/drills/__tests__/evaluator.test.ts`.
- **Approach:** `drillEvalReducer(criteria, input, prev) → DrillEvalState`, `input` a `DrillSample` or `SimEvent`. `hold-band`: accumulate continuous sim-time in the band (reset on leaving), pass at `seconds`, fail `drifted-to-no-go` on a `failOn` band/`no_go_entry`. `cross-gate`: on the matching maneuver event, open a controlled-window check over the next `controlledSteps` samples (speed ≥ `minSpeed`, no luff/no-go, settled sailing point of sail) → arms the gate; then a **swept-segment** crossing of the boat's per-step path (`prev.pos → sample.pos`) against the oriented gate in the required direction → pass; gaps `crossed-without-maneuvering` (gate crossed unarmed), `maneuvered-but-missed-gate` (armed, time out, no crossing), `wrong-gate-direction`, `tried-to-tack-not-jibe`, `stalled-in-the-turn`. A shared time-limit yields `timed-out`. **Latch** the first terminal status; later inputs return it unchanged. Pure, deterministic on sim time; no DOM/renderer.
- **Execution note:** Test-first — this is the design's core.
- **Patterns to follow:** `scoreCheckpoint` (pure exhaustive switch) and `checkpointSessionReducer` (latched state machine, frozen-input purity).
- **Test scenarios:**
  - hold-band: continuous time reaching `seconds` → passed; leaving the band resets the accumulator (no false pass from summed fragments); a `failOn`/`no_go_entry` → failed `drifted-to-no-go`; time limit → `timed-out`.
  - cross-gate happy: maneuver event → controlled window satisfied → swept crossing in the required direction → passed.
  - swept geometry: a fast two-sample path that straddles a narrow gate registers exactly one crossing; a near-miss does not; a crossing in the wrong direction → `wrong-gate-direction`; grazing an endpoint and starting on the gate line are handled deterministically; repeated crossings after pass are ignored (latched).
  - controlled window: a `jibe_complete` followed by a `no_go_entry`/luff within `controlledSteps` → failed `stalled-in-the-turn`; a `tack_complete` on a jibe drill → `tried-to-tack-not-jibe`.
  - unarmed crossing: crossing the gate with no prior maneuver → `crossed-without-maneuvering`.
  - latch + purity: once terminal, further samples/events return the same state; the reducer never mutates `prev` (frozen).
- **Verification:** `evaluator.test.ts` green; `tsc -b` clean.

### U4. The three drill definitions + validation guard

- **Goal:** Author the 3 v1 drills as data and guard them at build time.
- **Requirements:** R1, R4, R6, R7.
- **Dependencies:** U1, U3.
- **Files:** `src/drills/content.ts`; `src/drills/validate.ts`; `src/drills/__tests__/content.test.ts`; `src/drills/__tests__/validate.test.ts`.
- **Approach:** Author `hold-a-close-haul` (`hold-band` close-hauled for N s, `failOn` no-go), `tack-through-a-gate` (`cross-gate` `afterManeuver: 'tack'`, an oriented gate ahead on the beat), `jibe-through-a-gate` (`cross-gate` `afterManeuver: 'jibe'`, gate downwind) — binding `hold-close-hauled` / `tack-through-gate` / `jibe-through-gate`. Each has a visible `passText` + the `gapText` map. `validate.ts` rejects: a gate with coincident `a`/`b` or no `cross` direction; a marker outside a sane sim-world range; a missing `gapText` entry for a gap its criterion can emit; an empty `objective`/`passText`; a non-positive `timeLimitS`/`controlledSteps`/`minSpeed`; a criterion incoherent with the scenario. `content.test.ts` runs validation over the real `DRILLS`.
- **Execution note:** Test-first for `validate.ts`.
- **Patterns to follow:** `src/lessons/validate.ts` (validate the inputs that compute a graded outcome).
- **Test scenarios:**
  - Each of the 3 drills passes `validate` (over the real `DRILLS`).
  - A `cross-gate` with coincident gate points, or a missing `cross` direction → error.
  - A drill missing a `gapText` entry for a gap its criterion can emit → error.
  - A non-positive `timeLimitS`/`controlledSteps`/`minSpeed` → error.
  - A well-formed fixture passes; a criteria-less drill → error.
- **Verification:** `validate.test.ts` + `content.test.ts` green.

### U5. Drill-result persistence

- **Goal:** Persist a minimal, additive, attempt-identified result for MCR-176/178 without touching the lesson contract.
- **Requirements:** R9, KTD-8.
- **Dependencies:** U1.
- **Files:** `src/drills/results.ts`; `src/drills/__tests__/results.test.ts`.
- **Approach:** A pure `drillResultsReducer` (`recordResult` appends a `DrillResult`, deduped by `attemptId` so a double-record is a no-op) + `loadDrillResults`/`saveDrillResults` behind an injectable `{ storage?, now? }` seam, SSR/quota/corruption-safe, under `first-tack:drills:<courseId>`, gated by `DRILLS_VERSION`. Never throws; backs up + resets a corrupt payload.
- **Execution note:** Test-first; mirror `progress.test.ts` (Map-backed fake storage + fixed clock, no jsdom).
- **Patterns to follow:** `src/lessons/progress.ts` (injectable IO seam, pure reducer, structural load guard).
- **Test scenarios:**
  - `recordResult` appends; recording the same `attemptId` twice is idempotent (one entry); the reducer never mutates input (frozen).
  - `loadDrillResults` round-trips; returns empty on absent/SSR/corrupt; backs up before discarding corrupt.
  - A `DRILLS_VERSION` / envelope mismatch resets to empty.
  - `saveDrillResults` returns `{ok:false}` on a throwing storage without throwing.
- **Verification:** `results.test.ts` green; `tsc -b` clean.

### U6. Drill runner + markers + debrief

- **Goal:** Run a drill end to end — scenario, markers, per-step grading, debrief, retry — as a thin shell over the pure evaluator.
- **Requirements:** R5, R6, R7, KTD-6, KTD-7, KTD-9.
- **Dependencies:** U2, U3, U4, U5.
- **Files:** `src/drills/DrillRunner.tsx`; `src/drills/DrillDebrief.tsx`; `src/drills/markers.ts`; `src/drills/drills.css`.
- **Approach:** Mirror `SimCanvas`'s imperative lifecycle: `createSimulator` seeded with the scenario's `initial`+`env` **and an `onStep` that feeds the evaluator a `DrillSample` per fixed step**, plus a telemetry subscription feeding `SimEvent`s; `createScene`, `createLoop`, and marker meshes from `markers.ts` (gate = two buoys + a line, mark = one buoy; positions adapted from sim-world `Vec2` via `frameAdapter`, reusing `render/buoys.ts` palette). A small drill state machine (briefing → running → passed/failed → debrief); a live criteria/progress readout (HUD-cadence, display only); on the evaluator's terminal status, record exactly one `DrillResult` (attempt-latched) and render `DrillDebrief` (task-gap-action from `passText`/`gapText`). Retry re-seeds with a new attempt id. StrictMode double-mount + context loss handled the `SimCanvas` way; the terminal latch makes a double-feed harmless. No jsdom — the evaluator carries the logic (U3); the shell is verified live.
- **Patterns to follow:** `src/app/SimCanvas.tsx` (imperative lifecycle, StrictMode/context-loss hardening), `src/render/buoys.ts`, `src/render/frameAdapter.ts`, `src/app/Hud.tsx`.
- **Test scenarios:** `Test expectation: none (no jsdom)` — grading is covered by U3; the shell is verified live.
- **Verification:** Live preview — each drill: briefing shows objective + visible criteria; sailing to criteria → passed debrief; failing (drift to no-go / cross without maneuvering / stall the turn / wrong gate direction) → failed debrief naming the gap; retry re-seeds; exactly one result per attempt lands in `localStorage`. `tsc -b` + `npm run build` clean; existing tests green.

### U7. Standalone drill surface + mode wiring + lesson router

- **Goal:** Make drills reachable — a standalone catalog and a generic, id-first lesson→drill launch.
- **Requirements:** R8, KTD-10.
- **Dependencies:** U4, U6.
- **Files:** `src/drills/DrillCatalog.tsx`; `src/lessons/modeParam.ts`; `src/app/AppShell.tsx`; `src/lessons/blocks/DrillLinkBlock.tsx`; `src/lessons/LessonPlayer.tsx`; `src/lessons/LessonView.tsx`; `src/lessons/__tests__/modeParam.test.ts`.
- **Approach:** Extend `View` with `'drills'` + `?view=drills` parse/serialize. Lazy-load a drills surface in `AppShell` (code-split like `LessonView`) listing `DRILLS` and launching `DrillRunner`. Route `onLaunchDrill(ref)` by `ref.id` first, then `ref.subSkill`; a ref with no built drill keeps today's free-sail fallback. No shipped lesson content re-pointed (see Scope).
- **Patterns to follow:** `src/lessons/modeParam.ts` + `src/app/AppShell.tsx` (lazy mode-switch).
- **Test scenarios:** `modeParam` parse/serialize for `'drills'` (`parseView('?view=drills') === 'drills'`, `viewToSearch('drills') === '?view=drills'`) — pure unit test. Surfaces/router verified live.
- **Verification:** Live preview — `?view=drills` shows the catalog; launching runs a drill; a lesson CTA whose ref has a built drill launches it, one without falls back to free-sail. `tsc -b` + `npm run build` clean; the lessons bundle still code-splits.

---

## Scope Boundaries

**In scope:** the per-step seam, the drill engine (contract + pure evaluator), the 3 v1 drills, the runner + markers + debrief, attempt-latched result persistence, the standalone catalog, and the id-first lesson router.

### Deferred to Follow-Up Work

- **"Sail a triangle"** (the PRD's 4th launch drill): a composite multi-mark course with rounding detection + a new `sail-a-triangle` `SubSkillId`. The heaviest item; the other three cover the launch set's core.
- **Drills / repoint for the lesson 1–3 sub-skills** (`boat-tour`, `find-the-wind`, `points-of-sail-ladder`): those CTAs reference sub-skills v1 doesn't build, so they fall back to free-sail via the router. A live lesson→drill path in v1 needs either authoring those drills or re-pointing a lesson CTA (e.g. lesson 3 → `hold-close-hauled`) — lesson-content work, deferred (see Open Questions).
- **MCR-176 / MCR-178** consuming the persisted results.

### Outside this product's identity

- No scripted-waypoint or ghost-boat evaluation — pass/fail is read from the physics (R2).
- No new conditions (gusts/shifts/chop) — drills use the steady-breeze sim (MCR-182).

---

## Risks & Dependencies

- **Drill design is the PRD's named risk.** Mitigation: the tunables (hold seconds, gate placement/orientation, `minSpeed`, `controlledSteps`, time limits) are *data* on the drill, tuned live in U4/U6 without engine changes.
- **Grading on raw sign-flip events** would pass a stalled flop. Mitigation: the controlled-window check (KTD-4) is the core of the evaluator and is tested directly (U3).
- **Sampling resolution.** Mitigation: per-fixed-step feeding (KTD-2) + swept-segment crossing (KTD-3) grade at physics resolution; tested for fast crossings and grazes (U3).
- **Renderer lifecycle hazards + double-recording.** Mitigation: the runner copies `SimCanvas`'s hardened lifecycle; the terminal latch + `attemptId` dedup (KTD-6, U5) make a double-feed or double-mount idempotent.
- **Result-store drift from the lesson contract.** Mitigation: a separate `first-tack:drills:*` key + `DRILLS_VERSION`, additive-only; `Progress`/`PROGRESS_VERSION` untouched.
- **Dependency:** MCR-167 (sim + telemetry events + the `advance()` seam), MCR-168/169 (scene + buoys + frameAdapter), MCR-170/171 (controls + free-sail), and the lesson `SubSkillId`/`DrillRef` contract — all on `main`.

---

## Open Questions

- **Lesson→drill reconciliation in v1:** the id-first router is built but lights up no shipped lesson CTA (their sub-skills have no v1 drill). The lightest way to a live lesson→drill path is re-pointing lesson 3's drill CTA (`points-of-sail-ladder`) to `hold-close-hauled` (lesson 3 teaches close-hauled) — a one-line content touch flagged for approval, not assumed here.

---

## Sources & Research

- PRD `### Drill system` — `~/Documents/Work/30_Projects/First-Tack/docs/strategy/2026-06-12-first-tack-v1-prd.md`.
- `src/sim/telemetry.ts` — `tack_complete`/`jibe_complete` are TWA sign-flips (the reason for the controlled-window check); `no_go_entry`, `point_of_sail_change`, `pointOfSail(twa)`.
- `src/sim/index.ts` — `createSimulator({initial, controls, env})`, `advance()` (the per-step seam site, where `telemetry.update` runs), `stepN`, `state.t`, `frame()`.
- `src/app/SimCanvas.tsx` — the imperative lifecycle the runner mirrors (StrictMode + context-loss hardening); HUD poll is display-only.
- `src/render/buoys.ts` + `src/render/frameAdapter.ts` (`simPositionToThree`) — marker meshes + the sim-world→render coordinate adapter.
- `src/lessons/schema.ts` — `SubSkillId`, `DrillRef` (carries both `id` and `subSkill`); `src/lessons/blocks/DrillLinkBlock.tsx` — the CTA stub to replace.
- `src/lessons/progress.ts` — the injectable-IO + pure-reducer persistence pattern `results.ts` mirrors.
- `docs/solutions/2026-06-14-lessons-engine-patterns.md`, `docs/solutions/2026-06-15-tutor-engine-patterns.md` — no-jsdom, content-as-data, validate-the-graded-inputs, pure-reducer-for-stateful-UI + latched terminal state, forward-compat-by-reservation.

---

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | not run (prd-source; Caspian ran strategy) |
| Codex Review | `/codex review` (outside voice) | Independent 2nd opinion | 1 | issues_found | 11 raised (3 blockers); all folded |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | CLEAR | 11 issues, 0 critical gaps, 0 unresolved |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | not run (engine/contract; runner + debrief verified live) |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | not run |

**Step 0 (scope):** accepted — reuses the sim/telemetry/buoys/SimCanvas/progress patterns, builds no parallel infra. The 8-file complexity gate triggered but the count is essential (a new `src/drills/` subsystem + the mandated pure-logic/thin-React split); scope already minimized in planning (triangle deferred, catalog confirmed). No reduction.

**Findings (all folded into the plan):**
- Architecture (BLOCKER): grading from the 120 ms HUD poll misses fast gate crossings → **per-fixed-step `onStep` seam on `createSimulator`** (60 Hz), node-tested (U2, KTD-2).
- Architecture (BLOCKER): no per-fixed-step hook / event-sample ordering undefined → same `onStep` seam carries `(state, frame)` per step right after `telemetry.update`.
- Correctness (BLOCKER): `tack_complete`/`jibe_complete` are bare TWA sign-flips, not "good maneuver" → **post-maneuver controlled window** (speed/no-luff/settled) before a maneuver counts (KTD-4, U3).
- Contract: `jibe-safely` bound to `jibe-through-gate` but gateless → **jibe is now a gate drill** (`cross-gate` `afterManeuver:'jibe'`), unifies the criteria, matches the sub-skill (R4, KTD-3).
- Geometry: gate underspecified + fast-crossing/double-count → **oriented gate (direction) + swept-segment crossing + one-shot latch**, with tests for fast/grazing/start-on-gate/repeated (U1, U3).
- Coordinates: marker frame unspecified → **sim-world `Vec2` in the data, adapted to render via `frameAdapter`** (KTD-7).
- Forward-compat: result shape too thin → **enriched + attempt-latched** (`attemptId`, `criteriaVersion`), idempotent recording (KTD-6/8, U5).
- Routing: by sub-skill ignores stable id → **route by `DrillRef.id` first** (KTD-10, U7).
- Honesty: v1 lesson CTAs light up nothing without a deferred repoint → sharpened in R8 + Scope + Open Questions.

**Failure modes:** the new per-step + event double-feed and StrictMode double-mount are made harmless by the terminal latch + `attemptId` dedup. No silent-failure critical gaps.

**Parallelization:** U1 + U2 are independent roots (contract; sim seam). After U1: U3 (evaluator), U4 (content+validate), U5 (results) can proceed; U3 also needs U1. U6 (runner) needs U2/U3/U4/U5; U7 (surface) needs U4/U6. Lane A: U1 → U3 → U4 → U6 → U7; Lane B: U2 (sim seam) parallel; U5 (results) parallel after U1.

**CODEX:** ran (read-only, high effort); 11 findings (3 blockers), all absorbed.

**CROSS-MODEL:** no tension — Codex found more than the in-house pass; every finding was correct and folded.

**VERDICT:** ENG CLEARED — ready to implement.

NO UNRESOLVED DECISIONS

---

## Outcome

**Shipped** (2026-06-15) → [PR #9](https://github.com/zmcray/first-tack/pull/9), MCR-172 In Review (not merged — human's call).

All 7 units (U1→U7) landed as planned, in dependency order, on `zack/mcr-172-drill-system` (10 commits). The 3 load-bearing eng-review blockers all held up in implementation: per-fixed-step `onStep` grading, the post-maneuver controlled window, and the gate-based jibe binding `jibe-through-gate` (no `SubSkillId` change). Test-first held for every pure unit (U2–U5).

- **Verification:** 310 tests / 34 files; `tsc -b` + `vite` + `eslint` clean; CI not configured → verified green locally. Live: hold drill end-to-end (graded at exactly 6.0 sim-seconds → Passed → one attempt-latched result → retry yields distinct attempts); gate drill mounts + renders scene/marker/wind cues; lesson→drill router falls back to free-sail for unmatched sub-skills; zero console errors.
- **Code review** (`/ce-code-review`, 10 personas + Codex): no real P0/P1. 8 fixes applied — consensus removal of the dead `wrong-gate-direction` GapCode (before content/MCR-178 bound to it), result-history cap, top-of-`finish()` alive guard, briefing event-buffer drain, `crypto.randomUUID` fallback, `DrillId` dedup, dead-export removal, +8 pure-module tests.
- **Deferred (as planned):** "sail a triangle" drill; repointing lessons 1–3 sub-skill CTAs at built drills.
- **Residuals:** [MCR-246](https://linear.app/mcraygroup/issue/MCR-246) (new — gate-drill geometry tuning by sail-test) + comments on [MCR-243](https://linear.app/mcraygroup/issue/MCR-243) / [MCR-239](https://linear.app/mcraygroup/issue/MCR-239) / [MCR-178](https://linear.app/mcraygroup/issue/MCR-178).
- **Learnings:** `docs/solutions/2026-06-15-drill-system-patterns.md`.
