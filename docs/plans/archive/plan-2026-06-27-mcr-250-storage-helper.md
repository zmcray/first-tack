---
Created: 2026-06-27T14:34:41Z
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-250
Linear Branch: none
Task: Extract shared localStorage persistence helper
---

# MCR-250 Storage Helper

## Source

Linear is currently unavailable (`token_expired`), so this plan uses the local residual from `docs/plans/archive/plan-2026-06-16-sim-telemetry-tutor-srs-feed.md`: extract the shared localStorage persistence helper because `review/store.ts` is the third near-copy after lesson progress and drill results.

## Problem

`src/lessons/progress.ts`, `src/drills/results.ts`, and `src/review/store.ts` each carry a copy of the same storage mechanics: injected storage/clock, SSR-safe fallback, corrupt-payload backup, JSON parsing, and quota-safe save. Keeping three copies makes subtle persistence fixes likely to drift.

## Acceptance Criteria

- Add one pure helper for:
  - injected storage / guarded `window.localStorage` resolution;
  - safe JSON load;
  - timestamped backup on discarded payloads;
  - quota/SSR-safe JSON save.
- Preserve each store's public API, storage keys, backup keys, version/migration behavior, and empty fallback behavior.
- Keep schema-specific validation and migration decisions in each owning store.
- Cover helper behavior with unit tests.
- Existing progress, drill result, and review store tests still pass unchanged.

## Plan

1. Add focused tests for the helper's no-storage, throwing-storage, corrupt JSON backup, invalid payload backup, and safe save behavior.
2. Implement `src/storage/jsonStore.ts` with a small generic helper surface.
3. Refactor the three store modules to call the helper while preserving their validators/migration seams.
4. Run focused helper + existing store tests, then full test/build/lint.

## Self-Review

- Feasibility: all three stores already share the same shape.
- Scope: refactor only; no schema version bumps, migrations, UI, or behavior changes.
- Security/data: localStorage only; helper must never throw raw storage errors.
- Failure modes: corrupt or stale payloads must still be backed up before reset.
- Rollback: remove helper and inline the old logic; persisted data stays compatible either way.

## Outcome

- Added `src/storage/jsonStore.ts` for shared JSON load/save, guarded storage resolution, raw backup, and no-throw persistence.
- Refactored lesson progress, drill results, and review-card stores to use the helper while keeping their validators, migrations, storage keys, and empty fallbacks local.
- Verification: focused helper/store tests, full `npm test`, `npm run build`, and `npm run lint` passed; lint still reports the pre-existing `CheckpointBlock.tsx` hook dependency warning.
