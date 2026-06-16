---
Created: 2026-06-16
Flow: design
Linear Project: First Tack
Linear Issue: MCR-176
Linear Branch: zack/mcr-176-sim-telemetry-tutorsrs-feed
Task: Sim telemetry → tutor/SRS feed — emit review-card candidates and a reflective coaching prompt from sim mistakes, drill gaps, and checkpoint failures
---

# feat: Sim telemetry → tutor/SRS feed (MCR-176)

> **Plan-gate revision (2026-06-16):** hardened through the `flow:design` persona council (feasibility, scope, design, coherence, adversarial) and an architecture pass with a Codex outside voice. Folded: the classifier reduces over a **per-step `onStep` sample** (events are sparse transitions — nothing fires *at* the dwell-threshold moment, so an event-only reducer never fires in production; this also matches the `grade-physics-at-step-resolution` learning); free-sail threads `onStep` through `createSeededSimulator` (a small additive change — the original "no new sim API" claim was wrong); **pinching = sustained no-go co-occurring with luffing** (a real stall, guarding intentional high-pointing); candidates carry a bounded **`incidents` ring of `{id, at}`** so dedup survives reloads *and* FSRS spacing is preserved; the **`CardSource` union is explicit** so `gap`/`optionId`/`mistakeKind` are first-class, not lossy; `genre` is **dropped** (derivable from `source`); the misconception is **derived in `CheckpointBlock` and passed up via `onAttempt`** (it never reaches the attempt record); `nudgeForMistake` is **async from day one** (no interface) so the MCR-181 LLM swap is non-breaking; the live prompt is **free-sail-on, drill-opt-in via a toggle**.

## Summary

Build the **producer half of the closed loop**: a `src/review/` module that turns the learner's mistakes into **review-card candidates** and a **live in-sim reflective coaching prompt**. Three mistake signals feed one deduplicated candidate queue — **checkpoint failures** (a wrong answer + the misconception it matches), **drill gaps** (`DrillResult.gap`), and **sustained sim mistakes** (a pure classifier over the per-step sim state: pinching = stalled in the no-go zone; sustained luffing). When a sim mistake is detected in free-sail (or in a drill with live coaching toggled on), a minimal non-modal Socratic prompt surfaces — the always-on, sim-side complement to the lesson tutor.

This is `flow:design` because the **card-candidate schema**, the **card-identity/dedup contract**, the **incident-timing retention**, and the **mistake-classification policy** are hard to reverse once the scheduler (MCR-177) and mastery model (MCR-178) bind to them. It is the project's One Thing — "everything deferred connects them" — so the contract is the deliverable, not just the plumbing.

## Problem Frame

The PRD's M3 end-state is "the sim observes, the tutor responds, the review deck remembers." Both ends now exist on `main`: the sim emits telemetry and exposes a per-step `onStep` seam (MCR-167), drills grade themselves into `DrillResult` with typed `GapCode`s (MCR-172), and lessons record `CheckpointAttempt`s with the matched `tutorRung` (MCR-174/175). Two downstream schemas — `src/drills/schema.ts` and `src/lessons/schema.ts` — already name **"MCR-176 (review cards)"** as a binding consumer. What is missing is the connector: nothing reads those mistake signals and turns them into something the teaching layer can act on.

The deck that *remembers* (FSRS-lite scheduling + review UI) is MCR-177; mastery scoring is MCR-178; a live LLM tutor is MCR-181. MCR-176 owns only the **observe → respond** arc and the contract the deck will consume. Two honest risks shape the design. First, **queue flooding**: a naive "one card per telemetry event" rule would mint a card every time the learner tacks, blowing the PRD's "≤20 cards/day" cap — so candidates are keyed by concept and deduplicated. Second, **information loss**: the sim's raw telemetry lives in an in-memory ring that is gone on reload, so the deduped card must itself carry the per-incident timing FSRS needs.

---

## Scope Boundaries

### In scope (MCR-176, producer)

- A `src/review/` module: card-candidate schema, a deduplicated persisted store that retains bounded incident timing, a signal-mapping layer, a per-step telemetry mistake classifier, an async coaching-prompt selector, and a minimal prompt UI plus a drill live-coaching toggle.
- Emission from all three sources into one candidate queue, keyed so repeated mistakes reinforce one card (not many) while preserving recent incidents.
- A live in-sim reflective coaching prompt: on by default in free-sail; opt-in via a toggle inside drills. The candidate queue is fed from drill failures regardless of the toggle.
- The forward-compatible contract MCR-177/178 read.

### Deferred to sibling issues (do not build here)

- **FSRS-lite scheduling + the review-deck UI** — MCR-177. MCR-176 emits candidates and defines their shape; it never schedules, computes due dates, or renders a flashcard deck.
- **Mastery model / progress map** — MCR-178. MCR-176 tags candidates with `subSkill`/`misconceptionId`/`gap` so mastery can read them; it computes no skill levels.
- **Live LLM tutor and a responsive coaching ladder** — MCR-181. The prompt uses authored scripted copy behind an async contract; a responsive pump→hint→tell ladder in the sim is MCR-181's job.
- **Authored full card front/back content** — candidates reference stable source ids (checkpoint, sub-skill, mistake kind); rendering the actual review card is the deck's job (MCR-177), reusing the authored mistake/coaching copy MCR-176 ships.
- **Adaptive feedback fade** — needs the mastery signal; v1 uses a fixed throttle + session cap.
- **Extracting the shared localStorage persistence helper** — `review/store.ts` is the third near-copy of the `StorageLike` + reducer + corruption-backup pattern (`progress.ts`, `results.ts`). Extraction would refactor shipped, tested modules; filed as a follow-up, not done here.

**Kick-back rule:** this issue carries `prd-source`. If execution wants scope beyond the above (the scheduler, a responsive nudge ladder), stop and kick back to Caspian rather than expanding here.

---

## Requirements

### Card-candidate contract & store

- R1. A review-card candidate is DATA: a stable `cardKey`, a typed `CardSource` (explicit discriminated union carrying `gap` for drills, `optionId` for checkpoints, `mistakeKind` for sim — never lossy), an optional `subSkill` and `misconceptionId`, a monotonic `occurrences` count, first/last epoch timestamps, and a bounded `incidents` ring of `{id, at}` entries.
- R2. The store dedups by `cardKey`: a *new* incident (an `incidents.id` not already present) increments `occurrences`, advances `lastAt`, and appends `{id, at}`; a *repeat* incident id is a no-op. It never appends a second card. The `id` in each incident makes dedup survive reloads; the `at` preserves the inter-mistake spacing FSRS schedules on. Long-run per-incident history for checkpoints/drills still lives in `CheckpointAttempt`s / `DrillResult`s.
- R3. The store is a pure reducer plus thin IO behind an injectable storage adapter + clock, persisted under its own key `first-tack:review:${courseId}`, gated by a `REVIEW_VERSION`, bounded (evicting the least-entrenched card), SSR/quota/corruption-safe, and never throwing. `Progress`/`PROGRESS_VERSION`, `DrillResults`/`DRILLS_VERSION`, and the telemetry event names are untouched.
- R4. Every `cardKey` and `CardSource` id is a stable key (mirrors the telemetry-event-name and lesson/drill ID-stability contract): never renamed once shipped, because MCR-177/178 persist against them.

### Signal mapping & classification

- R5. A failed checkpoint attempt maps to a candidate keyed by its checkpoint, carrying the `misconceptionId` its wrong answer matches (when one matches) and the wrong `optionId`. The misconception is derived from the answer, independent of which tutor rung was shown.
- R6. A failed drill attempt (a `DrillResult` with a `gap`) maps to a candidate keyed by its `subSkill`, carrying the `gap` and the drill `attemptId` (the dedup incident id).
- R7. The classifier is a pure reducer over the per-step sim sample (`{t, twa, pointOfSail, luffing}`, fed via `onStep`). A **pinching** mistake fires when the boat is sustained in the no-go zone **while luffing** (a real stall, not deliberate high pointing) past a dwell threshold; a **sustained-luff** mistake fires when the boat luffs outside the no-go zone past a dwell threshold. Each fires once per episode, latched until recovery. A clean tack/jibe or a transient pass-through fires nothing.
- R8. Candidate creation stamps an epoch `at` via the injectable clock (the sample's `t` is sim-time, not wall-clock) and the incident `id` encodes the episode (e.g. `pinching@${episodeStartT}`) so a double-feed of the same episode dedups.

### In-sim reflective coaching prompt

- R9. On a freshly detected sim mistake, a single short Socratic prompt surfaces in the sim HUD — a reflection ("what happened to your speed just now?") pointing at an observable the wind-viz does not already show, non-modal and never blocking the controls. It is the sim-side pump-rung complement to the lesson tutor; it does not escalate or accept a reply in v1.
- R10. The prompt is **on by default in free-sail** and **off by default inside drills**, where a per-drill toggle (mirroring the existing wind-cue toggles) opts the learner into live coaching; with the toggle off, the drill's task-gap-action debrief and live status line are the only feedback (Mayer coherence — one layer at a time). Either way the prompt is throttled by a pure policy: at most one visible at a time, a cooldown that starts when it appears and is at least its visible duration, and a per-session cap. The candidate queue is fed from drill failures regardless of the toggle.
- R11. Prompt selection is a pure **async** plain function (`nudgeForMistake(mistake): Promise<CoachingNudge | null>`) — async from day one (not an interface) so a live LLM tutor (MCR-181) can replace it without a breaking UI retrofit (loading/cancel/error). The v1 implementation resolves instantly, mirroring `scriptedTutor`.

### Wiring & persistence

- R12. The three sources feed the store through one thin `ReviewFeed` seam (`recordCheckpointMiss`, `recordDrillResult`, `recordSimMistake`); each carries an incident `id`, so the store-level dedup (R2) makes a StrictMode remount, a double submit, or a reload-replay idempotent, while a genuinely new incident still increments.
- R13. The classifier wires into free-sail (`SimCanvas`) and drills (`DrillRunner`) via the simulator's per-step `onStep` seam: `DrillRunner` already constructs `createSimulator({onStep})`; free-sail threads an `onStep` through `createSeededSimulator` (a small additive change — the seam exists on `createSimulator`, free-sail just doesn't forward it today). The checkpoint source derives the misconception in `CheckpointBlock` (which holds the checkpoint + answer) and passes it up through `onAttempt`; `recordCheckpointMiss` is called at `LessonView`, where `lessonId` and `checkpointId` assemble. No surface gains a blocking dependency on the review module.

---

## Key Technical Decisions

- KTD-1. **New isolated module `src/review/`, mirroring `src/drills/`.** Schema, store, mapping, classifier, coach (selector + copy + throttle), and the prompt component live together; the store gets its own localStorage key and version, exactly as drills did, so MCR-176 adds a signal with zero risk to the lesson/drill contracts.
- KTD-2. **Candidates are keyed by concept, not incident (the flood guard) — but retain bounded incident timing + ids.** `cardKey` collapses repeated mistakes of the same kind into one reinforced card — `checkpoint:${lessonId}:${checkpointId}`, `drill:${subSkill}`, `sim:${mistakeKind}`. To keep the queue under the PRD's ≤20-cards/day cap while not starving the scheduler, each candidate carries a bounded `incidents` ring of `{id, at}` (capped like `RESULTS_PER_DRILL`) plus a monotonic `occurrences`. The `id` is the dedup key (R2); the `at` is the FSRS spacing signal. For the sim source this is the only persisted record (telemetry is in-memory), so the ring is what makes the sim signal forward-compatible rather than count-only.
- KTD-3. **`CardSource` is an explicit discriminated union; no `genre` field.** `{kind:'checkpoint', lessonId, checkpointId, optionId?, misconceptionId?}` | `{kind:'drill', drillId, subSkill, gap}` | `{kind:'sim', mistakeKind, subSkill?}`. Spelling it out keeps `gap`/`optionId`/`mistakeKind` first-class (the Codex "lossy schema" finding). Candidates reference these source ids rather than embedding authored card front/back; rendering the card — and deciding its atomic-vs-scenario genre — is MCR-177's job (`source` already encodes genre; a `schema.ts` comment records the mapping). The authored coaching copy MCR-176 ships (KTD-8) is the seed content MCR-177 reuses for sim cards.
- KTD-4. **The classifier reduces over the per-step sample, not events.** `SimEvent`s are sparse one-shot transitions (`no_go_entry` fires once, then silence) — nothing arrives *at* the dwell-threshold moment, so an event-only reducer passes synthetic tests but never fires in production. Instead the classifier is a pure latched state machine fed the per-step sample `{t, twa, pointOfSail, luffing}` via `onStep` (mirrors `reduceHoldBand`'s continuous-time accumulation, and the `grade-physics-at-step-resolution-not-ui-cadence` learning). **Pinching** = sustained no-go *while luffing* (the co-occurrence is the built-in intent guard — a boat pointing high but still driving never luffs, so it never flags); **sustained-luff** = luffing outside no-go past the threshold. One mistake per episode, latched until recovery, `lastT` seeded from the first sample (never assume `t` starts at 0 — free-sail pre-rolls). **Accidental-jibe-by-the-lee stays deferred** — intent is unknowable in free-sail; inside a drill it already surfaces as a `GapCode`.
- KTD-5. **The store is a pure reducer + injectable IO, mechanics copied from `src/drills/results.ts`, but collapsing instead of appending.** `reviewStoreReducer` (dedup-by-`cardKey`, skips a repeat incident `id`, appends `{id, at}` to the bounded ring otherwise, never mutates), `loadReviewCards`/`saveReviewCards` (SSR/quota/corruption-safe, back up raw payload before discarding, return `{ok}` not a throw), `REVIEW_VERSION = 1`, a `migrate` seam returning `null` until there is a prior version. The cap (`MAX_REVIEW_CARDS`) evicts the **least-entrenched** card (fewest `occurrences`, tie-broken by oldest `lastAt`) so the producer never silently drops a high-frequency mistake the scheduler hasn't seen.
- KTD-6. **One thin `ReviewFeed` orchestrator, not scattered writes.** `createReviewFeed({courseId, env})` exposes `recordCheckpointMiss`, `recordDrillResult`, `recordSimMistake`; each maps its input to a candidate (pure) with an incident `id` and applies it to the store (load → reduce → save), stamping `at` via `env.now`. Surfaces never touch localStorage directly. Node-testable with a fake storage + fixed clock; no jsdom. Dedup is uniform: the store skips an `id` already in a card's ring, so a StrictMode double-mount, a double submit, or a reload-replay all collapse to one increment.
- KTD-7. **Sim mistakes wire through the per-step `onStep` seam.** `DrillRunner` already constructs `createSimulator({onStep})` and runs the drill evaluator off it — the classifier shares that stream. Free-sail (`SimCanvas` → `createSeededSimulator`) does not forward an `onStep` today, so this adds an optional `onStep` param to `createSeededSimulator` that threads to `createSimulator` (small, additive; `createLoop` and `SimCanvas`'s existing setup are otherwise untouched). Each surface subscribes a fresh classifier inside its `useEffect` (torn down on cleanup, never a ref surviving a StrictMode remount) and pipes mistakes to `recordSimMistake` + the prompt state.
- KTD-8. **The coaching prompt is the visible sim-side reflection — async-pluggable, kept minimal.** `nudgeForMistake(mistake)` returns `Promise<CoachingNudge | null>` from a `const NUDGE_COPY: Record<MistakeKind, string>` literal inlined in `coach.ts` (two kinds do not warrant a separate `content.ts`). It is a plain async function, **not** a `NudgeStrategy` interface — async from day one so MCR-181's LLM coach drops in without a breaking UI retrofit (per the `pluggable-iface-must-be-async-from-day-one` learning), no premature interface (per the scope review). Copy is a reflection pointing at a non-visual observable the wind-viz does not already show (speed drop, telltale state), never a correction. The throttle (`nudgeThrottleReducer`: one-at-a-time via `visibleSince`, `NUDGE_COOLDOWN_S ≥ NUDGE_SHOW_S` measured from appearance, `MAX_NUDGES_PER_SESSION`) stays a sync pure reducer.
- KTD-9. **The checkpoint misconception is derived in `CheckpointBlock` and passed up via `onAttempt`.** `matchedMisconceptionId` lives on the transient `TutorMove` and only on hint/prompt rungs; it never reaches the `recordAttempt` dispatch. So MCR-176 exports `matchMisconception(checkpoint, answer)` from `tutor.ts`, calls it in `CheckpointBlock` (which holds the checkpoint + the submitted answer), and includes the result in the `onAttempt` payload. `recordCheckpointMiss({lessonId, checkpointId, optionId, misconceptionId})` is called at `LessonView`, where `lessonId` is in scope and `checkpointId` arrives from `LessonPlayer` — the layers that actually hold those ids. `CheckpointAttempt` is **not** widened (no `PROGRESS_VERSION` bump).
- KTD-10. **No surface takes a hard dependency on the review module.** Every hook is fire-and-forget: a failed/full/SSR store returns `{ok:false}` and sailing/lessons continue. The review feed degrades silently, exactly as `saveDrillResults`/`saveProgress` already do.

---

## High-Level Technical Design

Multi-source fan-in to one store, plus a side-channel to the live prompt. The classifier is the only stateful new component; it reads the per-step sample, everything downstream is pure mapping + persistence.

```mermaid
flowchart TB
  subgraph sources [Mistake sources]
    CP[Checkpoint failure<br/>CheckpointBlock: matchMisconception]
    DR[Drill gap<br/>DrillResult.gap + attemptId]
    SS[Per-step sample<br/>onStep: t, twa, pointOfSail, luffing]
  end

  SS --> CL[classifier.ts<br/>pure latched per-step SM<br/>no-go AND luff = pinching<br/>luff outside no-go = sustained-luff]

  CP --> FEED[ReviewFeed<br/>recordCheckpointMiss / recordDrillResult / recordSimMistake<br/>each carries an incident id]
  DR --> FEED
  CL --> FEED
  CL --> COACH[coach.ts<br/>async nudgeForMistake + sync throttle reducer]

  FEED --> MAP[mapping.ts<br/>signal → candidate + cardKey + incident id]
  MAP --> STORE[(review store<br/>dedup by cardKey, incidents id,at ring<br/>first-tack:review:courseId)]

  COACH --> NUDGE[CoachNudge.tsx<br/>free-sail on; drill opt-in toggle]

  STORE -. consumed later .-> M177[MCR-177 scheduler + deck]
  STORE -. consumed later .-> M178[MCR-178 mastery]
```

Authoritative notes the diagram abbreviates: the checkpoint and drill sources are already-classified mistakes (no classifier needed); only the per-step sample passes through `classifier.ts`. The drill source feeds the queue regardless of the live-coaching toggle. The dashed edges are the deferred consumers — MCR-176 writes the store and stops there.

---

## Output Structure

```
src/review/
  schema.ts          # ReviewCardCandidate, CardSource (explicit union), MistakeKind, REVIEW_VERSION, cardKey helpers
  store.ts           # pure reducer + injectable persistence (mechanics from drills/results.ts)
  mapping.ts         # pure signal → candidate functions (with incident ids)
  classifier.ts      # pure latched state machine over the per-step sample
  coach.ts           # async nudgeForMistake + authored copy + sync throttle reducer
  feed.ts            # createReviewFeed orchestrator (thin IO over store + mapping)
  CoachNudge.tsx     # minimal non-modal HUD prompt component
  __tests__/
    store.test.ts
    mapping.test.ts
    classifier.test.ts
    coach.test.ts
    feed.test.ts
```

---

## Implementation Units

Test-first throughout (write the failing Vitest spec before the implementation for each unit). Pure modules are node-testable without jsdom; the UI/wiring units are verified live via the dev server + a screenshot.

### U1. Review-card candidate schema + persisted store

- Goal: the contract MCR-177/178 bind to, plus a dedup-by-`cardKey` store that retains incident ids + timing.
- Requirements: R1, R2, R3, R4.
- Dependencies: none.
- Files: `src/review/schema.ts`, `src/review/store.ts`, `src/review/__tests__/store.test.ts`.
- Approach: define `ReviewCardCandidate` (`cardKey`, `source: CardSource`, `subSkill?`, `misconceptionId?`, `occurrences`, `firstAt`, `lastAt`, `incidents: readonly {id: string; at: number}[]`), the explicit `CardSource` union (KTD-3), `MistakeKind` (`pinching` | `sustained-luff`), `REVIEW_VERSION = 1`, and an `INCIDENT_RING` cap. A `schema.ts` comment records the `source`→genre mapping for MCR-177. Copy the `results.ts` IO shape; `reviewStoreReducer`'s apply-candidate action: if the card's `incidents` already contains the incoming `id`, return state unchanged (idempotent); else increment `occurrences`, advance `lastAt`, append `{id, at}` (capped at `INCIDENT_RING`), refresh `source`/`misconceptionId`; never mutate input. `loadReviewCards`/`saveReviewCards` behind `StorageLike` + injectable `now`, `migrate` returning `null`, raw-payload backup before discard, well-formed-envelope guard, `MAX_REVIEW_CARDS` eviction by fewest `occurrences` then oldest `lastAt`.
- Patterns to follow: `src/drills/results.ts`, `src/lessons/progress.ts` (`isWellFormed` guard).
- Test scenarios:
  - First candidate for a `cardKey` → `occurrences: 1`, equal `firstAt`/`lastAt`, `incidents: [{id, at}]`.
  - Second candidate, same `cardKey`, **new** `id` → `occurrences: 2`, advanced `lastAt`, both incidents present. Covers AE2.
  - Second candidate, same `cardKey`, **repeat** `id` → unchanged (idempotent across reloads). Covers AE6.
  - Past `INCIDENT_RING` incidents, the ring keeps the most recent N while `occurrences` keeps counting.
  - Distinct `cardKey`s coexist.
  - `loadReviewCards`: absent key → empty; corrupt JSON → backup + empty; version/envelope mismatch → backup + empty.
  - `saveReviewCards`: quota throw → `{ok:false}`, no throw; SSR → `{ok:false}`.
  - At `MAX_REVIEW_CARDS`, the fewest-`occurrences` card is evicted (tie → oldest `lastAt`).
  - Reducer never mutates a frozen input.
- Verification: `store.test.ts` green; `npm run build` typechecks.

### U2. Signal mapping (checkpoint + drill → candidate)

- Goal: pure functions turning the two already-classified signals into candidates with incident ids.
- Requirements: R5, R6, R8.
- Dependencies: U1.
- Files: `src/review/mapping.ts`, `src/review/__tests__/mapping.test.ts`.
- Approach: `candidateFromCheckpointMiss({lessonId, checkpointId, optionId, misconceptionId?}, at)` → `cardKey: checkpoint:${lessonId}:${checkpointId}`, incident `id: ${checkpointId}:${at}`, carry `optionId`/`misconceptionId`. `candidateFromDrillResult(result, at)` → guard `passed === false && gap`, `cardKey: drill:${subSkill}`, incident `id: result.attemptId`, carry `gap`/`subSkill`. A passed drill maps to `null`.
- Patterns to follow: `src/drills/evaluator.ts`, `src/lessons/checkpoint.ts`.
- Test scenarios:
  - Checkpoint miss with a matched misconception → candidate carrying `misconceptionId`, `optionId`, correct `cardKey`, incident id.
  - Checkpoint miss with no match → `misconceptionId` undefined, candidate still produced.
  - Failed `DrillResult` with `gap` → candidate keyed by `subSkill`, incident `id === attemptId`, carrying `gap`. Covers AE1.
  - Passed `DrillResult` → `null`.
- Verification: `mapping.test.ts` green.

### U3. Telemetry mistake classifier

- Goal: convert the per-step sample stream into sustained-stall mistakes without flooding or false-positiving on intentional dwell.
- Requirements: R7, R8.
- Dependencies: none (consumed by U4/U5).
- Files: `src/review/classifier.ts`, `src/review/__tests__/classifier.test.ts`.
- Approach: a pure reducer `mistakeClassifierReducer(state, sample)` over `{t, twa, pointOfSail, luffing}`. Accumulate continuous sim-time of no-go∧luff and of luff-outside-no-go (`reduceHoldBand` idiom, `lastT ?? sample.t` seed). Crossing `PINCH_DWELL_S` emits one `pinching` (episode `id` `pinching@${episodeStartT}`), latched until `pointOfSail` leaves no-go or `luffing` clears; crossing `LUFF_DWELL_S` emits one `sustained-luff`, latched until luff clears. Thresholds are named constants, tuned live.
- Execution note: start from a failing test feeding a synthetic per-step sample stream — the dwell/latch/co-occurrence behavior is the whole risk.
- Patterns to follow: `src/drills/evaluator.ts` `reduceHoldBand` (continuous-time accumulation, latch, `lastT` seed), `src/sim/telemetry.ts` (detector episode state).
- Test scenarios:
  - No-go entered and left within < `PINCH_DWELL_S`, no luff → no mistake (clean tack). Covers AE3.
  - No-go + luff sustained past `PINCH_DWELL_S` → exactly one `pinching`, not one per step.
  - Sustained no-go **without** luffing (pointing high but driving) → no `pinching` (intent guard).
  - Recovery + second co-occurring dwell → second `pinching` with a distinct episode id (latch resets).
  - Luffing outside no-go past `LUFF_DWELL_S` → one `sustained-luff`.
  - Non-zero starting `t` (pre-rolled free-sail clock) → no false immediate emit.
- Verification: `classifier.test.ts` green.

### U4. ReviewFeed orchestrator

- Goal: one thin, idempotent seam from each source to the store.
- Requirements: R12, R3 (degradation), R8 (clock).
- Dependencies: U1, U2, U3.
- Files: `src/review/feed.ts`, `src/review/__tests__/feed.test.ts`.
- Approach: `createReviewFeed({courseId, env})` exposing `recordCheckpointMiss(...)`, `recordDrillResult(result)`, `recordSimMistake(mistake)`. Each maps (U2/U3 helpers) to a candidate with an incident `id` → loads the store → reduces → saves; stamps `at` via `env.now`; returns `{ok}`; swallows store failures. Dedup is delegated to the store's `id`-skip (R2), so all three sources are uniformly idempotent.
- Patterns to follow: `src/drills/results.ts` load→reduce→save call sites.
- Test scenarios:
  - `recordDrillResult` on a failed result writes one candidate; re-feeding the identical `attemptId` writes nothing new; a different failed attempt of the same `subSkill` increments `occurrences` and appends an incident.
  - `recordCheckpointMiss` writes a candidate; re-feeding the same `${checkpointId}:${at}` is a no-op.
  - `recordSimMistake` writes a candidate; re-feeding the same episode id is a no-op; a new episode increments.
  - A store-save failure (fake storage throws) → `{ok:false}`, no throw.
  - All writes use the injected clock for `at`.
- Verification: `feed.test.ts` green.

### U5. Coaching-prompt selection + throttle

- Goal: async pure selection of the in-sim Socratic prompt and its sync throttle policy.
- Requirements: R9, R10, R11.
- Dependencies: U3.
- Files: `src/review/coach.ts`, `src/review/__tests__/coach.test.ts`.
- Approach: `nudgeForMistake(mistake): Promise<CoachingNudge | null>` — a plain async function (no interface) over a `const NUDGE_COPY: Record<MistakeKind, string>` literal inlined in `coach.ts`. Copy is a reflection pointing at a non-visual observable — e.g. `pinching: "What happened to your speed just now?"`, `sustained-luff: "What are the telltales telling you to do with the sheet?"` — never a correction. v1 resolves instantly (`Promise.resolve`, mirroring `scriptedTutor`). A sync pure `nudgeThrottleReducer(state, {mistake, at})` enforces one-at-a-time via `visibleSince`, `NUDGE_COOLDOWN_S` (≥ `NUDGE_SHOW_S`, measured from appearance), and `MAX_NUDGES_PER_SESSION`.
- Patterns to follow: `src/lessons/tutor.ts` (async-from-day-one, scripted-but-pluggable, serializable strings), `src/drills/schema.ts` `gapText` (authored copy as data).
- Test scenarios:
  - `await nudgeForMistake(kind)` for each `MistakeKind` resolves to non-empty reflective copy (ends in `?`, not an imperative).
  - First mistake → a prompt; a second within `NUDGE_COOLDOWN_S` → suppressed; one after the cooldown → shows.
  - `NUDGE_COOLDOWN_S ≥ NUDGE_SHOW_S`, so a new prompt never appears while one is visible.
  - Past `MAX_NUDGES_PER_SESSION`, further mistakes are suppressed.
- Verification: `coach.test.ts` green.

### U6. Wire sources into surfaces

- Goal: connect the three sources at their real hook points.
- Requirements: R12, R13.
- Dependencies: U4, U5.
- Files: `src/render/seedSimulator.ts` (forward an optional `onStep`), `src/app/SimCanvas.tsx`, `src/drills/DrillRunner.tsx`, `src/lessons/blocks/CheckpointBlock.tsx`, `src/lessons/LessonPlayer.tsx`, `src/lessons/LessonView.tsx`, `src/lessons/tutor.ts` (export `matchMisconception`).
- Approach: instantiate a `ReviewFeed` per surface (keyed by `courseId`). Add an optional `onStep` to `createSeededSimulator` that threads to `createSimulator`. In `SimCanvas`/`DrillRunner`, run a fresh classifier off the `onStep` stream **inside the effect** (torn down on cleanup), pipe mistakes to `recordSimMistake` + (subject to the surface/toggle gate of R10) the prompt-throttle state. Where `DrillRunner` records its `DrillResult`, also call `recordDrillResult`. In `CheckpointBlock`, on a wrong submit, call `matchMisconception(checkpoint, answer)` and include `misconceptionId`/`optionId` in the `onAttempt` payload; `recordCheckpointMiss({lessonId, checkpointId, optionId, misconceptionId})` is invoked at `LessonView` (lessonId) using the `checkpointId` forwarded through `LessonPlayer`. Every call is fire-and-forget.
- Execution note: changes span 7 files across packages — isolate the sim-surface wiring, the drill-surface wiring + toggle, and the lesson/checkpoint hook (CheckpointBlock → LessonPlayer → LessonView prop thread) as independent edits, merged at the end. Classifier instance fresh per mount, never a surviving ref.
- Patterns to follow: the `onStep`-fed evaluator wiring in `DrillRunner.tsx`; the `Simulator`/`createLoop` setup in `SimCanvas.tsx`; the `onAttempt` prop thread `CheckpointBlock`→`LessonPlayer`→`LessonView`.
- Test scenarios: covered by U1–U5 pure tests + the live verification below; no new jsdom test (repo posture).
- Verification: live — fail a drill, confirm a candidate in `first-tack:review:*` via `preview_eval`; stall (no-go + luff) in free-sail, confirm a `pinching` candidate + a prompt; clean tack → neither.

### U7. CoachNudge component, drill toggle, and mount

- Goal: the visible non-modal reflective prompt + the per-drill live-coaching toggle.
- Requirements: R9, R10.
- Dependencies: U5, U6.
- Files: `src/review/CoachNudge.tsx`, mounted in `src/app/SimCanvas.tsx` and `src/drills/DrillRunner.tsx`; drill toggle alongside the existing HUD toggles (`src/app/Hud.tsx` / `src/app/windToggles.ts` pattern).
- Approach: a prompt anchored **lower-center**, clear of the right-edge compass tape and the lower control cluster / Relaunch button, max two lines, inheriting the HUD's `pointer-events: none`. Auto-dismiss after `NUDGE_SHOW_S` (timer-only in v1). In `DrillRunner`, a small toggle (default off) enables the prompt during the drill, mirroring the wind-cue toggle control; free-sail shows it by default with no toggle needed. Styled to match the HUD.
- Test scenarios: `Test expectation: none — presentational; selection/throttle logic is covered in U5; toggle default-off is verified live.`
- Verification: live — screenshot the prompt on a free-sail stall; confirm controls still respond and the boat is unobscured; confirm it auto-dismisses and respects the cooldown; confirm a drill shows no prompt until the toggle is on. (The boat visual-fidelity bar applies to the scene behind it.)

---

## Acceptance Criteria

The issue body said "to be defined during build." These are the proposed acceptance criteria; they double as the end-to-end checks at review.

- AE1. **Drill failure → card.** Failing a drill (e.g. drifting to no-go in `hold-close-hauled`) produces exactly one candidate keyed `drill:hold-close-hauled`, carrying the `gap`, incident id `= attemptId`. A second *distinct* failure increments `occurrences` to 2 — still one card.
- AE2. **Dedup holds the cap, timing survives.** N distinct mistakes of the same concept → one card with `occurrences: N` and up to `INCIDENT_RING` recent `{id, at}` entries — never N cards, never count-only.
- AE3. **Stall → card + prompt; clean tack → neither.** A sustained stall (no-go + luffing) in free-sail produces a `sim:pinching` candidate and one prompt; a clean tack through the no-go zone produces neither. Prompt throttle and candidate dedup are independent.
- AE4. **Checkpoint miss → tagged card.** A wrong checkpoint answer whose option matches a misconception produces a candidate carrying that `misconceptionId` and the `optionId`; a non-matching wrong answer produces a candidate with `misconceptionId` undefined.
- AE5. **Isolation + safety.** `PROGRESS_VERSION`, `DRILLS_VERSION`, and the telemetry event names are unchanged; a corrupt/full/SSR review store never throws and never blocks sailing or lessons.
- AE6. **Idempotent across reloads.** Re-feeding an incident `id` already in a card's ring (StrictMode remount, double submit, replay) is a no-op — no phantom increment.

---

## Risks & Dependencies

- **Classifier thresholds and taxonomy are a tuning risk** (the named project risk is "feels like sailing"). `PINCH_DWELL_S`/`LUFF_DWELL_S` too low floods; too high misses real stalls. The two-kind taxonomy is deliberately coarse — the precise mistakes (the 7 `GapCode`s) come through the drill source; free-sail contributes two always-on signals. **Falsification plan:** during live verification, count false-positive prompts on intentional maneuvers; if the no-go+luff guard still fires on deliberate depowering/parking more than rarely, narrow the sim source to drills-only and document it.
- **Prompt annoyance.** Mitigation: one-at-a-time + cooldown + session cap (R10), free-sail-on / drill-opt-in, reflection-not-correction copy pointing at a non-visual observable (R9), non-blocking lower-center placement.
- **Contract churn risk.** MCR-177/178 bind to `cardKey`, `CardSource`, `subSkill`, `misconceptionId`, `gap`, and the `incidents` ring. `cardKey`/`source` get the full `flow:design` rigor; `genre` was dropped (derivable, additive-later) so the contract carries only what MCR-177 cannot reconstruct.
- **Dependencies:** all upstream ends exist on `main`. No new packages. Downstream consumers (MCR-177/178) deferred.

## Open Questions

- Should the prompt escalate to a hint on a repeat mistake (a 2-rung pump→hint micro-ladder reusing misconception remediation), making "the tutor responds" more literal? Held out of v1 to keep the prompt minimal; the async `nudgeForMistake` contract already accommodates it. Flagged for a possible follow-up issue rather than expanded here.
- Should `sim:pinching` carry a `subSkill` tag (e.g. `escape-irons`) for mastery, or stay mistake-kind-only in v1? The `CardSource` sim field is optional; populate it in U2/U3 mapping if a clean mapping exists, else leave it for MCR-178.

---

## GSTACK REVIEW REPORT

**Step 0 scope:** accepted as-is (drills-parallel module structure confirmed; not overbuild). **Mode:** FULL_REVIEW.

### What already exists (reused, not rebuilt)

- Telemetry + per-step `onStep` seam (`src/sim/index.ts`, `telemetry.ts`) — the classifier's input. Reused.
- `DrillResult` + `GapCode` (`src/drills/schema.ts`, `results.ts`) — drill mistake signal + the reducer/IO persistence pattern. Reused as the store's template.
- `CheckpointAttempt` + `matchMisconception` (`src/lessons/schema.ts`, `tutor.ts`) — checkpoint signal + misconception vocabulary. Reused.
- HUD toggle pattern (`src/app/windToggles.ts`, `Hud.tsx`) — the drill live-coaching toggle mirrors it. Reused.

### NOT in scope (deferred, with rationale)

- FSRS scheduler + review-deck UI (MCR-177) — consumer, not producer.
- Mastery scoring (MCR-178) — reads candidates; computes nothing here.
- Live LLM tutor / responsive nudge ladder (MCR-181) — async contract preserved; no model call.
- Shared persistence-helper extraction — would refactor shipped `progress.ts`/`results.ts`; **file as a Linear follow-up** (the third copy is the point where extraction starts to pay).
- Accidental-jibe sim source — intent unknowable in free-sail; drills already cover it via `GapCode`.

### Failure modes (per new codepath)

| Codepath | Failure | Test? | Handled? | User sees |
|---|---|---|---|---|
| `saveReviewCards` | localStorage quota | U1 | Yes — `{ok:false}` | Nothing (review data non-critical; by design) |
| `loadReviewCards` | corrupt payload | U1 | Yes — backup + empty | Fresh queue (recovers) |
| `classifier` | boat starts in-no-go / non-zero `t` | U3 | Yes — `lastT` seed | Correct (no false emit) |
| feed re-entry | StrictMode remount / replay | U1, U4 | Yes — store `id`-dedup | Nothing (idempotent) |
| `onStep` thread to free-sail | not forwarded → classifier never fires | live (AE3) | **verify carefully** | Silent: no sim prompt/card |
| checkpoint prop-thread | misconception lost | U2 (no-match) | Degrades — untagged card | Card still created |
| async `nudgeForMistake` | future LLM promise rejects | — | add `.catch` at await → no prompt | Nothing (degraded) |

No critical gap (no failure is silent AND unhandled AND untested). The one to watch: the free-sail `onStep` thread — a silent no-op if mis-wired, caught only by the mandatory live check (AE3). The async-await site needs a `.catch` (noted for U7) so a future rejected promise degrades to no-prompt rather than an unhandled rejection.

### Parallelization

Largely sequential within `src/review/` (one module). Genuine parallel opportunities for subagents (one tree, no worktrees needed — module is small):

| Step | Modules | Depends on |
|---|---|---|
| U1 store/schema | `review/` | — |
| U3 classifier | `review/` | — |
| U2 mapping | `review/` | U1 |
| U5 coach | `review/` | U3 |
| U4 feed | `review/` | U1, U2, U3 |
| U6 wiring | `render/`, `app/`, `drills/`, `lessons/`, `sim` | U4, U5 |
| U7 UI + toggle | `review/`, `app/`, `drills/` | U5, U6 |

- **Lane A:** U1 → U2 (store contract, then mapping). **Lane B:** U3 → U5 (classifier, then coach) — independent of A, different files. Run A + B in parallel.
- **Barrier:** U4 (needs U1+U2+U3).
- Then U6, then U7. U6's three edits (sim-surface / drill-surface / lesson-prop-thread) are independent and parallelizable across subagents.

### Review dashboard

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | (prd-source: Caspian already ran strategy) |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | CLEAR | 2 decisions + 1 cross-model tension, all folded; persistence-DRY → follow-up |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | (covered by design-lens persona in the plan gate) |

Plus the upstream `/ce-plan` persona council (feasibility, scope, design, coherence, adversarial) — ~15 findings, all integrated.

**CROSS-MODEL:** Codex (outside voice) found 5 problems the Claude council missed — 2 genuine bugs in the council's own revision (event-only classifier can't detect dwell; drill prompt suppressed exactly when it'd fire). Both resolved (per-step `onStep`; free-sail-on / drill-opt-in toggle). The other 3 (incident-id dedup, explicit `CardSource`, checkpoint prop-thread boundary) folded as corrections.

**VERDICT:** ENG CLEARED — architecture, data model, failure modes, and test coverage locked. Ready to implement.

NO UNRESOLVED DECISIONS

---

## Outcome

**Shipped** (2026-06-16, PR [#11](https://github.com/zmcray/first-tack/pull/11), merged to `main`). All 7 units (U1–U7) landed across 6 commits, test-first.

- **Built:** `src/review/` module (schema, store, mapping, classifier, coach, feed, CoachNudge) + wiring into free-sail (`SimCanvas`), drills (`DrillRunner` + opt-in toggle), and lesson checkpoints (`CheckpointBlock`→`LessonView`). 34 new unit tests; full suite green (389); `tsc -b` clean; production build passes. No `PROGRESS_VERSION`/`DRILLS_VERSION`/telemetry changes.
- **Verification:** closed loop verified live in-browser via the checkpoint source (wrong answer → correctly-shaped candidate in localStorage; dedup increment confirmed; tutor un-regressed; zero console errors). The sim-driven sources (drill gap, free-sail pinching + nudge) were **not** drivable in the headless preview (page stays `hidden` → `requestAnimationFrame` paused → render loop frozen); their logic is unit-tested and shares the verified feed→store path. **A manual sail-through is recommended** to confirm the live nudge + `sim:pinching` candidate.
- **Deviations from plan:** classifier confirmed on the per-step `onStep` sample (the plan's hardened decision); a code-review fix kept the classifier dwell continuous across the drill toggle and reset it after the sim pre-roll. Drill/checkpoint incidents use their own epoch `at` (the injected clock is reserved for the sim source, which lacks wall-clock).
- **Residual:** [MCR-250](https://linear.app/mcraygroup/issue/MCR-250) — extract the shared localStorage persistence helper (`review/store.ts` is the 3rd near-copy).
- **Learnings:** `docs/solutions/2026-06-16-review-feed-patterns.md`.
