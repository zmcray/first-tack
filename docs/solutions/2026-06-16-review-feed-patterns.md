---
date: 2026-06-16
type: architecture
issue: MCR-176
module: src/review/
tags: [react, sim, latched-reducer, localStorage, forward-compat-contract, no-jsdom, dedup, async-pluggable, raf-verification]
---

# Sim telemetry → tutor/SRS feed — patterns & pitfalls (MCR-176)

Compound learnings from building the closed-loop PRODUCER: sim mistakes / drill gaps / checkpoint
failures → deduplicated review-card candidates + a live coaching prompt. Read before touching
`src/review/`, building the FSRS scheduler (MCR-177) or mastery model (MCR-178) against the candidate
shape, or wiring a live LLM coach (MCR-181). Shares its pure-core + no-jsdom lineage with the
[drill-system patterns](2026-06-15-drill-system-patterns.md).

## What worked

- **A sustained-dwell signal must sample the per-step stream, not the events.** The classifier reduces over the per-step `onStep` sample (`{t, pointOfSail, luffing}`), accumulating continuous sim-time like `reduceHoldBand`. The first revision tried to reduce over `SimEvent`s (`no_go_entry`/`luff_start`) to avoid threading `onStep` through free-sail — but `SimEvent`s are sparse one-shot transitions: nothing fires *at* the dwell threshold, so the reducer passes synthetic event-stream tests yet **never fires in production**. The Codex outside voice caught it; the prior `grade-physics-at-step-resolution` learning agreed. Any duration/dwell signal needs a per-step clock, not edges.
- **Dedup by concept, but keep a bounded incident ring.** One candidate per `cardKey` (collapses repeated mistakes → honors the ≤20-cards/day cap), but each carries `incidents: {id, at}[]`. The `id` makes dedup survive reloads (a re-fed `attemptId` / `checkpointId:at` / `mistakeKind@episodeStartT` is a no-op); the `at` preserves the inter-mistake spacing FSRS schedules on. A count-only collapse would have been silently lossy for the sim source (telemetry is in-memory, gone on reload — no backing store to recover intervals from). Collapsing ≠ discarding history.
- **Co-occurrence as a built-in intent guard.** "Pinching" = sustained no-go **AND** luffing — a real stall, not deliberate high-pointing (a boat pointing high but still driving never luffs). Expressing the guard as a conjunction of two signals already on the sample avoided a whole class of free-sail false positives without needing controls/intent state.
- **Live-verify the rAF-independent path; unit-test + sail-test the rest.** See the pitfall below — the headless preview can't drive the sim. The checkpoint source is pure DOM (click a wrong answer), so it verified the full `feed → store → localStorage` wiring live; the sim-driven sources share that exact path and are exhaustively unit-tested. Separate "wiring reachable live" from "logic correct" from "feel tuned."
- **Mirror the proven store lineage.** `reviewStoreReducer` + injectable `{storage, now}` + version gate + corruption backup + `{ok}`-returns mirror `drills/results.ts` exactly — node-tested, frozen-input purity, own `first-tack:review:*` key. No new persistence shape invented.

## Pitfalls the plan missed (caught in review — don't repeat)

- **The headless preview keeps the page `hidden`, so `requestAnimationFrame` is paused and the sim is frozen.** `rafTicksIn2s === 0`, `document.visibilityState === 'hidden'`. Any feature driven by the rAF render loop (free-sail steering, drill grading, the sim-mistake classifier) **cannot be driven in `preview_eval`** — synthetic keydowns register but the loop never folds them in. Verify rAF-independent paths live (checkpoint DOM interaction writes to localStorage with no loop); for sim-driven behavior, unit-test the logic and flag a manual sail-through. Generalizes MCR-172's "geometry you can't auto-sail" learning to *anything* behind rAF.
- **A long-lived classifier gated by a toggle fabricates dwell across the gap.** The drill live-coaching toggle first gated whether the classifier was *fed*; flipping it off froze `lastT`, so the next sample after re-enabling computed `dt = sample.t - lastT` against a stale clock and instantly crossed the threshold. Fix: **always reduce the classifier** (keep `lastT` continuous), gate only whether the prompt is *shown*. A dwell reducer's continuity is a property of being fed every step, not of a flag.
- **Reset a stateful classifier after the sim pre-roll.** `createSeededSimulator` runs an ~8 s pre-roll that now feeds `onStep`, so the classifier accumulates pre-roll samples before the player takes the helm. Reset it (`initialClassifier()`) immediately after construction (and on relaunch, *after* the new seed) so pre-roll dwell never carries into the first live seconds.
- **An opaque `source` blob is lossy; spell out the discriminated union.** The first revision risked burying `gap`/`optionId`/`mistakeKind` inside an under-specified `source`. An explicit `CardSource` union (checkpoint | drill | sim) keeps each first-class, so MCR-177 can render card content and MCR-178 can read skill tags without reverse-engineering a blob. Codex flagged it.

## New patterns established (reusable)

- **Pluggable selector: async function, not an interface.** `nudgeForMistake(mistake): Promise<CoachingNudge | null>` is a plain async function — async from day one (so the MCR-181 LLM swap is non-breaking, per the `pluggable-iface-must-be-async-from-day-one` learning) but **not** a `NudgeStrategy` interface (no premature abstraction with one impl). Reconciles "async boundary now" with "no speculative interface": lock the async *signature*, defer the *interface* until a second implementation exists.
- **Derive, don't persist, what's reconstructable.** Dropped a `genre` field (atomic vs scenario) from the candidate — `source.kind` already encodes it, so MCR-177 derives it. A persisted field with one hypothetical consumer is a migration obligation; the `cardKey`/`source` keys (everything persists against them) get the full rigor, additive-optional tags get deferred.
- **Derive the misconception at the block, thread it up via the callback — don't widen the persisted record.** The matched misconception lives only on the transient `TutorMove`; it never reaches `recordAttempt`. So `CheckpointBlock` re-derives it via exported `matchMisconception(checkpoint, answer)` and raises it on the `onAttempt(attempt, miss)` payload to `LessonView` (which holds `lessonId`). `CheckpointAttempt` is **not** widened — `PROGRESS_VERSION` stays 1. A non-persisted context object on the callback is the seam for "the owner needs more than the record stores."
- **Fire-and-forget producer, never a hard dependency.** Every feed call returns `{ok}` and swallows failures; a degraded/full/SSR review store never blocks sailing or a lesson. New observe-only surfaces should degrade silently like `saveProgress`/`saveDrillResults`, never throw into the path they observe.
- **Avoid double-counting at the source boundary.** In a drill, the *gap* feeds the queue (`recordDrillResult`); the classifier there drives only the prompt — it does NOT also emit a `sim:*` card. One mistake, one queue signal: pick which source owns the card per surface.
