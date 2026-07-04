---
Created: 2026-06-27T09:13:00-04:00
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-239
Linear Branch: zack/mcr-239-lessons-progress-cross-tab-write-safety-last-write-wins
Task: Lessons progress cross-tab write safety
---

# Lessons Progress Cross-Tab Write Safety

## Summary

Fix the last-write-wins persistence gap where stale in-memory lesson progress from one tab can overwrite newer checkpoint attempts written by another tab. Fold in the Linear issue comment that identified the same risk in drill results, because it is the same localStorage whole-envelope overwrite pattern.

Chosen approach: merge-on-write in the persistence layer. `saveProgress` and `saveDrillResults` should re-read the current persisted envelope, merge append-only histories, then write the merged result. This protects the audit trail even if callers keep stale state snapshots.

## Requirements

1. `saveProgress` must preserve checkpoint attempts already persisted by another tab.
2. Progress attempt merge must union per lesson and checkpoint.
3. Progress attempt dedupe must use the attempt timestamp (`at`) within a checkpoint, per MCR-239.
4. Progress merge must keep lesson completion status, earliest completion timestamp, and latest visit timestamp.
5. `saveProgress` must retain existing SSR/quota/corruption safety and `{ ok }` contract.
6. `saveDrillResults` must preserve drill attempts already persisted by another tab.
7. Drill result merge must dedupe by stable `attemptId`.
8. Drill result merge must continue enforcing `RESULTS_PER_DRILL`.
9. No UI or storage-event listener is required for this issue.

## Scope Boundaries

In scope:

- `src/lessons/progress.ts`
- `src/lessons/__tests__/progress.test.ts`
- `src/drills/results.ts`
- `src/drills/__tests__/results.test.ts`

Out of scope:

- Cross-tab live UI rehydration.
- Shared persistence helper extraction (MCR-250).
- Mastery model behavior (MCR-178).
- Browser multi-tab e2e automation; node-level storage-adapter tests are enough for this persistence invariant.

## Implementation Plan

### Unit 1: Progress Merge-On-Write

Add pure merge helpers in `src/lessons/progress.ts`:

- Merge course envelopes only when schema/course identity matches the current load rules.
- Merge lessons by id.
- Merge checkpoint attempts by checkpoint id, deduping by `attempt.at`.
- Sort merged attempts by `at` so history remains deterministic.
- Preserve the strongest status (`complete` over `in-progress` over `not-started`).
- Use the earliest `completedAt` when both sides are complete; use latest `lastVisitedAt`.

Tests:

- Two stale progress snapshots writing different lesson/checkpoint attempts both survive.
- Two writes to the same checkpoint with the same `at` dedupe.
- Complete lesson state is not downgraded by a stale in-progress snapshot.
- Existing save behavior still returns `{ ok: false }` on unavailable/throwing storage.

### Unit 2: Drill Results Merge-On-Write

Add pure merge helpers in `src/drills/results.ts`:

- Merge drills by drill id.
- Dedupe results by `attemptId`.
- Sort by `at`.
- Apply `RESULTS_PER_DRILL` after merge.

Tests:

- Two stale drill-result snapshots writing different attempts both survive.
- Duplicate `attemptId` keeps first persisted result.
- Merged histories still cap at `RESULTS_PER_DRILL`.
- Existing save behavior still returns `{ ok: false }` on unavailable/throwing storage.

## Self-Review Gate

Feasibility: clear. The stores already have injectable `StorageLike`, pure reducers, and node tests.

Scope: bounded. The drill-results addition is included because the Linear issue comment explicitly names the same bug and asks to apply the same fix.

Security/privacy: unchanged. All data stays in localStorage.

Failure modes:

- Corrupt persisted payload: existing load path backs up and resets; merge should not bypass that.
- Quota failure: save still returns `{ ok: false }`.
- Same-timestamp attempts: first persisted record wins for deterministic dedupe.

Test strategy: test-first unit coverage in progress/results stores, then full `npm test`, `npm run build`, and `npm run lint`.

## Outcome

Shipped in PR #20: `https://github.com/zmcray/first-tack/pull/20`.

Implemented merge-on-write for lessons progress and drill results. `saveProgress` now merges with the persisted envelope before writing, preserving per-checkpoint attempts from stale tab snapshots, deduping attempts by timestamp, keeping complete lessons complete, and taking the latest visit time. `saveDrillResults` now merges with persisted results before writing, deduping by `attemptId` and applying `RESULTS_PER_DRILL` after merge.

Verification:

- `npm test -- src/lessons/__tests__/progress.test.ts` passed (24 tests).
- `npm test -- src/drills/__tests__/results.test.ts` passed (13 tests).
- `npm test` passed (429 tests).
- `npm run build` passed with the existing Vite chunk-size warning.
- `npm run lint` passed with the existing `react-hooks/exhaustive-deps` warning in `src/lessons/blocks/CheckpointBlock.tsx`.

Residuals filed: none.
