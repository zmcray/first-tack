---
date: 2026-06-27
type: reliability
issue: MCR-239
module: src/lessons/, src/drills/
tags: [localStorage, cross-tab, merge-on-write, persistence, audit-trail]
---

# Cross-tab localStorage merge pattern (MCR-239)

MCR-239 fixes the stale-snapshot overwrite class for append-only learner histories. Read this before adding another localStorage-backed audit trail.

## Pattern

- **Persist with merge-on-write for append-only histories.** Before writing a whole-envelope store, re-read the current persisted envelope and merge histories. A reducer can stay pure and local, but the save boundary must defend against another tab's newer snapshot.
- **Dedupe by the producer's stable event key.** Lesson checkpoint attempts dedupe by `attempt.at` within the checkpoint, matching the residual's requirement. Drill results dedupe by `attemptId`.
- **Persisted record wins on duplicate keys.** If two stale snapshots contain the same event key with different payloads, keep the already-persisted one. This makes retries deterministic and avoids a stale tab rewriting history.
- **Apply caps after merge.** For bounded histories like `RESULTS_PER_DRILL`, merge first, sort deterministically, then cap. Capping before merge can drop unrelated attempts.

## Avoid

- **Storage-event-only fixes.** Rehydrating UI from `storage` events can improve live cross-tab display later, but it does not protect the write boundary by itself. The save path still needs to be safe.
- **Shared helper extraction while fixing a data-loss bug.** MCR-250 can extract the repeated persistence skeleton later. For MCR-239, keeping the fix local reduced blast radius and preserved the existing store contracts.
