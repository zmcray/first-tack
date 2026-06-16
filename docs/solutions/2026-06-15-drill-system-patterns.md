---
date: 2026-06-15
type: architecture
issue: MCR-172
module: src/drills/
tags: [react, three-js, sim, physics-grading, latched-reducer, localStorage, forward-compat-contract, no-jsdom]
---

# Drill system — patterns & pitfalls (MCR-172)

Compound learnings from building the drill engine (physics-graded evaluator + 3 drills + runner + result store).
Read before touching `src/drills/`, or building MCR-176 (telemetry feed) / MCR-178 (mastery) against the result shape.
Shares its pure-core + no-jsdom lineage with the [lessons-engine patterns](2026-06-14-lessons-engine-patterns.md).

## What worked

- **Grade off the fixed-step physics loop, not the render/HUD cadence.** The evaluator is fed once per fixed 60 Hz sim step via an `onStep(state, frame)` seam on `createSimulator.advance()` (invoked right after `telemetry.update`) — NOT the 120 ms HUD poll, NOT a per-rAF `createLoop` hook. A boat at speed clears a gate *between* two 120 ms samples, so the poll misses fast crossings; per-rAF couples the grade to frame rate. The seam is a pure addition — free-sail/SimCanvas pass no `onStep` and behave identically. `/plan-eng-review` caught this before code; it is the load-bearing decision of the whole subsystem.
- **Swept-segment crossing, not point-in-gate.** A gate counts as crossed by testing the boat's per-step path segment (`prev.pos → sample.pos`) against the oriented gate segment, with a one-shot terminal latch. Sampling position alone tunnels through the gate at speed. Test the fast-crossing, grazing-endpoint, and start-on-gate cases explicitly (a sample landing *on* the line must be deterministic — strict open-segment intersection → no spurious pass).
- **A raw maneuver event is not a _good_ maneuver.** `tack_complete` / `jibe_complete` fire on a bare TWA sign-flip — a stalled flop into irons fires one too. Only arm the gate if the next `controlledSteps` samples stay controlled (speed ≥ `minSpeed`, not luffing, on a sailing point of sail); otherwise emit a specific gap (`stalled-in-the-turn` / `tried-to-tack-not-jibe`). This post-event "controlled window" is what makes the grade fair, and it was invisible until the eng-review named it.
- **Bind existing reserved ids; don't widen the union.** All 3 drills bind existing `SubSkillId` members. The jibe drill was deliberately reframed as gate-based so it binds `jibe-through-gate` with **no** `SubSkillId` change — the forward-compat-by-reservation slots reserved in MCR-175 paid off exactly as designed.
- **Mirror the proven pure-core lineage instead of inventing one.** The evaluator is a latched reducer (mirrors `checkpointSession.ts`: `if (status !== 'running') return prev`); the result store is a pure reducer + injectable `{ storage, now }` (mirrors `lessons/progress.ts`). Both are fully node-tested with frozen-input purity assertions — no jsdom, fully deterministic.
- **Live verification proves the wiring; unit tests prove the logic.** The hold drill passing at *exactly* 6.0 sim-seconds confirmed the grade runs on sim time per fixed step (not wall-clock, not frame-coupled). One live sail validated the seam that 300 unit tests couldn't reach.

## Pitfalls the plan missed (caught in review — don't repeat)

- **Don't ship a gap code the evaluator can't emit.** The schema reserved a `wrong-gate-direction` GapCode the evaluator never produced (a wrong-direction crossing is *ignored*, not failed). 7-reviewer consensus: delete it before content and MCR-178 bind to the persisted contract. Reserve forward-compat *fields* (versioned, additive) freely — but enumerate *only* the variants you actually emit. A dead union member is a contract liability downstream consumers must handle, not free headroom.
- **StrictMode resets the `alive` flag on every remount — re-arm it in setup.** Same class of bug as MCR-174: an effect cleanup sets `alive = false`, but StrictMode's setup→cleanup→setup sequence leaves a once-initialized flag stuck false on the second setup. Declare `let alive = true` *inside* the effect body (re-runs each setup) and put the `if (!alive) return` guard at the TOP of any deferred terminal callback (`finish()`), so a terminal step in the last frame before unmount can't `setState`/persist.
- **Drain the event buffer whenever you're not grading.** The sim's `onEvent` accumulates into a buffer the evaluator drains per step. During briefing/debrief (`!grading`) events still fire — clear the buffer each step so a pre-Start maneuver doesn't leak into the next attempt's grade.
- **`crypto.randomUUID` is not guaranteed.** Attempt ids use `globalThis.crypto?.randomUUID?.() ?? \`attempt-${Date.now()}-${rand}\``. Don't assume the Web Crypto API exists in every runtime (older Safari, non-secure contexts).

## New patterns established (reusable)

- **Versioned snapshot + idempotency key on every persisted result.** Each `DrillResult` carries `criteriaVersion` (the grading-rubric snapshot it was judged under, so re-tuned criteria never retro-invalidate old results) and `attemptId` (recordResult is idempotent per attempt — first write wins, capped history). This is the shape downstream mastery (MCR-178) must read *defensively*; `criteriaVersion` is the tuning snapshot, not a throwaway.
- **Isolated additive store, never a shared bag.** Drill results live under their own `first-tack:drills:<courseId>` key gated by `DRILLS_VERSION`, fully separate from the lesson `Progress` contract (`PROGRESS_VERSION` untouched). A new persisted surface gets its own key + version — so it versions, corrupts, and resets independently — rather than a new field bolted onto an existing payload.
- **Geometry you can't auto-sail gets unit-tested + a tuning issue, not a block.** The gate drills can't be driven to pass/fail via automated preview keystrokes (you can't script a controlled tack through a gate with raw keydowns). So: exhaustively unit-test the evaluator (is the engine correct?), and file the *placement* question (does this gate sit where a real tack lands?) as a Linear tuning issue ([MCR-246](https://linear.app/mcraygroup/issue/MCR-246)) for a human sail-test. Separate "is the engine correct" (testable now) from "is the content tuned" (needs a human in the loop) — don't let the untestable half block the shippable half.
- **Route by stable id first, then degrade gracefully.** The lesson→drill launcher (`resolveDrill`) matches `DrillRef.id` first, then `subSkill`, then returns `undefined` → free-sail. Id-first lets a lesson point at an exact drill; sub-skill fallback still resolves *something* if the id drifts; undefined→fallback means an unbuilt drill degrades to a working surface instead of throwing.
