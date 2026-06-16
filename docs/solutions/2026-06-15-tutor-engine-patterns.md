---
date: 2026-06-15
type: architecture
issue: MCR-174
module: src/lessons/
tags: [react, async-ui, pluggable-contract, pure-reducer, no-jsdom, strictmode, forward-compat-contract, llm-ready]
---

# Socratic tutor engine — patterns & pitfalls (MCR-174)

Compound learnings from building the async, pluggable tutor engine (the EMT contract +
`tutor.ts` engine + `checkpointSession.ts` reducer + `CheckpointBlock` ladder UI).
Read before touching `src/lessons/` tutor code or building MCR-181 (LLM tutor) / MCR-178 (mastery).

## What worked

- **Make a "pluggable for later" interface async + serializable FROM DAY ONE.** The tutor exists to be swapped for a live LLM (MCR-181) behind the same contract. The single highest-value decision (caught by the `/plan-eng-review` + Codex pass, then locked in the plan) was defining `TutorStrategy.next(ctx): Promise<TutorMove>` — **async** and **string-typed** (no `ReactNode` crosses the boundary) — even though the v1 `scriptedTutor` resolves synchronously via `Promise.resolve`. A sync, JSX-returning contract would force a breaking interface change + a UI retrofit (loading/cancel/error states) the moment the async impl lands. Pay the (tiny) async cost up front.
- **Pure reducer for an async-UI state machine.** The ladder logic (rung advance, the `tell` floor, anti-bottom-out, the `tutorRung` stamped on each attempt) lives in `checkpointSession.ts` as a pure reducer mirroring `progressReducer`. The React component is a thin `await`+`dispatch` shell. Result: the entire non-trivial state machine is node-testable with **no jsdom**, and the component carries only the impure `await`. This is THE pattern for any async UI in this repo.
- **Vertical-slice the contract on one real consumer before building the engine.** U1 authored the `l1-cp-halyard` ladder against the new schema before any engine code, pressure-testing the EMT shape early (same lesson as MCR-175's first-consumer slice).
- **Extend "validate the graded inputs" to the ids that SELECT remediation.** `validateTutor` rejects a misconception trigger that is dangling, points at the *correct* answer, mismatches the question kind (`bands` on a choice / `optionIds` on point-of-sail), or is double-claimed — all of which would silently never (or ambiguously) fire. Same discipline as MCR-175's `windRad` guard, applied to the trigger ids.

## Pitfalls the plan missed (caught in review — don't repeat)

- **The StrictMode liveness-ref trap (caught only by LIVE verification, not tests or types).** An unmount-guard written as `useEffect(() => () => { aliveRef.current = false }, [])` leaves the ref **false** after React 19 StrictMode's setup→cleanup→setup, so every async resolve is dropped and the UI sticks on "Checking…". Fix: set it true on mount too — `useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false } }, [])`. Pure-module tests and `tsc` were green; only clicking the real app surfaced it.
- **A pure reducer must self-enforce its own invariants, not delegate to the component.** The component disabled the Check button during `awaitingTutor`, but the reducer's `submit` only guarded `selected===null || locked`. A fast double-Check (two clicks before React commits) passed both component guards and the reducer accepted both → a duplicate persisted attempt + a second tutor call (a duplicate network call under MCR-181). Add the `awaitingTutor` guard to the reducer itself.
- **Trim state the reducer stores but nothing reads.** `checkpointSession` stored a `score` field no consumer read — dead weight on a public state shape that four downstream issues bind to. Removed in review.
- **Verify async-ordering "race" findings against the actual dispatch timing.** Two reviewer "P1" race findings (StrictMode double-record of the attempt; `at` timestamp stamped after the tutor resolves) were **false positives**: the `pendingAttempt` effect fires right after the *synchronous* `submit` dispatch, before the `await`, and StrictMode only double-invokes effects at mount (where `pendingAttempt` is null). The attempt records synchronously and independently of the tutor resolving (R6). Don't apply a "fix" to a race that the timing already precludes.

## New patterns established (reusable)

- **Async-pluggable-from-day-one (the headline).** When a v1 scripted/heuristic strategy will later be swapped for an LLM or a service, the seam interface is `next(ctx): Promise<T>` with **serializable** in/out (strings, not JSX/DOM) at design time. v1 wraps its sync result in `Promise.resolve`. Inject from one high place (here: `LessonView → LessonPlayer → CheckpointBlock`, default `scriptedTutor`) so the swap is a one-line addition, not a component edit.
- **Reducer computes the side-effect descriptor; a thin effect drains it once.** `submit` produces a `pendingAttempt` object (with derived fields like `tutorRung`); a `useEffect([state.pendingAttempt])` records it via an `onAttempt` ref and dispatches `attemptRecorded` to clear it. Keeps all derivation pure/testable; the lone impurity is the single recording call.
- **Component re-runs the reducer to read post-dispatch state instead of duplicating logic.** To know which rung to ask the tutor for, the component does `const next = reducer(state, submit)` and reads `next.turn` (then dispatches the same action) rather than re-deriving the advance rule — no DRY drift between component and reducer.
- **Pluggability needs a clean *output* boundary too (KTD-7).** The strategy returns `{rung, text: string, ...}` — serializable, loggable, LLM-emittable. Rich teaching (JSX, diagrams) stays in prose/diagram blocks, never in the coached text. (Open follow-up for MCR-181: the *input* `TutorContext.checkpoint` still carries `ReactNode` fields an LLM adapter must extract — narrow it or document the extraction. Filed on MCR-181.)
