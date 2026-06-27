---
Created: 2026-06-27T09:02:00-04:00
Flow: design
Linear Project: First Tack
Linear Issue: MCR-177
Linear Branch: zack/mcr-177-spaced-repetition-fsrs-lite
Task: Spaced repetition (FSRS-lite)
---

# Spaced Repetition (FSRS-lite)

## Summary

Build the MCR-177 scheduler layer that consumes the existing MCR-176 review-card candidates and produces a capped, stable daily review queue. The work is deliberately bounded to scheduling, persistence, and card presentation metadata; it does not add a full review-session UI, mastery map, LLM tutor, audio, or new lesson content.

The scheduler must preserve the already-shipped review candidate identity contract: `ReviewCardCandidate.cardKey` is the persisted scheduling key, and candidate `incidents` provide the mistake timing signal. A degraded scheduler store must never break sailing, lessons, drills, or the fire-and-forget review producer.

## Problem Frame

MCR-176 records deduplicated review-card candidates from checkpoint misses, drill failures, and sustained sim mistakes. Those candidates are not yet scheduled. Without MCR-177, repeated mistakes accumulate as raw candidates but the product has no principled due/new queue, no review rating state, and no workload guard beyond producer-side dedupe.

MCR-177 turns that candidate pool into a small FSRS-inspired queue:

- Two card genres: `atomic` for checkpoint knowledge recall, `scenario` for drill/sim applied mistakes.
- Desired retention target: 0.90, represented in scheduling constants and interval behavior.
- Workload cap: fewer than or equal to 20 review cards per local day at steady state.
- Soft lapse penalties: a failed review reduces stability/difficulty without resetting all history.
- Local persistence only, matching existing `progress`, `drill results`, and `review candidate` stores.

## Sources And Existing Patterns

- Linear MCR-177: FSRS-lite scheduler, two genres, 0.90 desired retention, capped new cards, soft lapse penalties, workload under 20 cards/day.
- MCR-176 producer contract: `src/review/schema.ts`, `src/review/store.ts`, `src/review/feed.ts`.
- Persistence lineage: `src/lessons/progress.ts`, `src/drills/results.ts`, `src/review/store.ts`.
- Review feed learnings: `docs/solutions/2026-06-16-review-feed-patterns.md`.

The repo-local PRD path referenced by Linear (`docs/strategy/2026-06-12-first-tack-v1-prd.md`) is absent, so this plan uses the Linear issue and shipped producer contract as source of truth.

## Requirements

1. Bind schedule state to stable `cardKey`; never duplicate schedule entries for the same candidate.
2. Derive card genre from candidate source: checkpoint -> `atomic`; drill/sim -> `scenario`.
3. Convert candidates into queue entries without mutating the candidate store.
4. Keep a separate scheduler store under its own key and schema version.
5. Persist review state per card: due date, last reviewed time, review count, lapse count, difficulty, stability, elapsed days, and rating history summary.
6. Support four review ratings: `again`, `hard`, `good`, `easy`.
7. Implement FSRS-lite interval behavior with 0.90 desired retention as an explicit constant.
8. Apply soft lapse penalties on `again`: due soon, increment lapses, reduce stability, increase difficulty, but keep review history.
9. Cap each generated queue to at most 20 cards/day, with due cards before new cards.
10. Cap new cards/day separately so a large producer backlog cannot flood the learner.
11. Sort due cards deterministically by overdue age, candidate recurrence signal, and stable key.
12. Degrade safely: SSR/no storage/corrupt storage/quota returns usable values or `{ ok: false }`, never throws into the app path.

## Scope Boundaries

In scope:

- Pure scheduling module under `src/review/`.
- Scheduler persistence with injectable storage and clock.
- Queue selection from `ReviewCards`.
- Lightweight card descriptor helpers for future UI.
- Focused unit tests for reducer, queue selection, persistence, genre derivation, and lapse behavior.

Out of scope:

- Full review-session UI or route.
- New authored card content.
- Mastery stage computation and progress map (MCR-178).
- Live LLM tutor content generation (MCR-181).
- Shared localStorage helper refactor (MCR-250).
- Cross-tab write safety refactor for lessons progress (MCR-239).

## Key Technical Decisions

### KTD-1: Separate Scheduler Store

Create a scheduler store such as `first-tack:srs:${courseId}` rather than widening `first-tack:review:${courseId}`. The candidate store is the producer contract; scheduling state is a consumer-owned concern with separate versioning and migration.

### KTD-2: Candidate Store Remains Read-Only

The queue builder reads `ReviewCards` and scheduler state, then returns derived due/new items. It does not delete or mark candidate records. This keeps the producer idempotent and lets future mastery/LLM consumers read the same source.

### KTD-3: FSRS-lite, Not Full FSRS

Implement a deterministic approximation using stability, difficulty, desired retention, and rating-specific interval multipliers. Do not add an external FSRS dependency or import a full algorithm that exceeds the issue scope.

### KTD-4: Review State Created Lazily

New schedule state appears when a card is first reviewed or explicitly introduced by queue generation. Queue generation can return new candidate items without immediately writing state, keeping browse/preview reads side-effect free.

### KTD-5: Due Before New

The daily queue prioritizes existing due scheduled cards. New cards fill remaining capacity, sorted by producer recurrence (`occurrences`, `lastAt`) and `cardKey`. This honors the workload cap while surfacing repeated mistakes first.

## High-Level Design

Add `src/review/srs.ts` as a pure-core module:

- Types: `ReviewRating`, `ReviewGenre`, `SrsCardState`, `SrsSchedule`, `ReviewQueueItem`.
- Constants: `SRS_VERSION`, `DESIRED_RETENTION = 0.9`, `MAX_DAILY_REVIEWS = 20`, `MAX_NEW_PER_DAY`.
- Reducer: `srsReducer(state, action)` with `reviewCard` and optional `introduceCard` actions.
- Queue selector: `buildReviewQueue(candidates, schedule, options)`.
- Persistence: `loadSrsSchedule`, `saveSrsSchedule`, `srsStorageKey`, mirroring `review/store.ts`.
- Helpers: `genreForCandidate(candidate)`, `descriptorForCandidate(candidate)`.

The reducer should be frozen-input safe and should avoid wall-clock globals by receiving `at` in actions or `now` in queue options.

## Implementation Units

### Unit 1: Scheduler Schema And Reducer

Files:

- `src/review/srs.ts`
- `src/review/__tests__/srs.test.ts`

Work:

- Define scheduler state and persisted envelope.
- Implement `emptySrsSchedule(courseId)`.
- Implement `srsReducer` with `reviewCard` action.
- Implement rating math:
  - `again`: due in minutes/hours, lapse count increments, stability reduced but not zeroed.
  - `hard`: short interval growth, difficulty worsens slightly.
  - `good`: normal interval growth.
  - `easy`: larger interval growth, difficulty eases slightly.
- Clamp difficulty/stability to sane ranges.

Test scenarios:

- First `good` review creates a scheduled card due in the future.
- `easy` produces a longer interval than `good`, which is longer than `hard`.
- `again` keeps prior history, increments lapses, and schedules sooner than `hard`.
- Re-reviewing a known card increments review count and advances `lastReviewedAt`.
- Reducer does not mutate frozen input.

### Unit 2: Queue Builder And Genre Derivation

Files:

- `src/review/srs.ts`
- `src/review/__tests__/srs.test.ts`

Work:

- Derive `atomic` vs `scenario` from `ReviewCardCandidate.source.kind`.
- Return due scheduled cards first.
- Fill with new unscheduled candidates up to the daily cap.
- Keep total queue length at or below 20.
- Sort deterministically.

Test scenarios:

- Checkpoint candidate returns `atomic`.
- Drill and sim candidates return `scenario`.
- Due scheduled cards appear before new cards.
- Queue length is capped at 20 even with more due/new candidates.
- New card selection favors higher `occurrences`, then newer `lastAt`, then stable `cardKey`.
- Unknown scheduled card without a candidate is ignored rather than crashing.

### Unit 3: Scheduler Persistence

Files:

- `src/review/srs.ts`
- `src/review/__tests__/srs.test.ts`

Work:

- Add storage key `first-tack:srs:${courseId}`.
- Implement `loadSrsSchedule` / `saveSrsSchedule` with injectable `StorageLike` and clock.
- Back up corrupt or version-mismatched payloads before resetting.
- Return empty schedule on SSR, absent key, throwing read, or unmigratable payload.
- Return `{ ok: false }` on throwing write.

Test scenarios:

- Save/load round-trip preserves scheduled cards.
- No storage and absent key return empty schedule.
- Corrupt JSON is backed up and reset.
- Version mismatch is backed up and reset.
- Throwing storage does not throw from load or save.

### Unit 4: Public Integration Seam

Files:

- `src/review/srs.ts`
- `src/review/__tests__/srs.test.ts`
- Optional: `src/review/index.ts` only if the repo already needs an aggregate export.

Work:

- Export the scheduler API directly from `src/review/srs.ts`.
- Keep `createReviewFeed` unchanged.
- Provide enough item metadata for a future review UI to render without reverse-engineering `source`.

Test scenarios:

- Queue item preserves `cardKey`, source, genre, due/new status, occurrences, and scheduling state when present.
- Queue builder does not write to storage or candidate state.

## Failure Modes

- Corrupt scheduler state: back up raw payload and reset.
- Candidate key renamed: existing schedule state becomes orphaned; avoid by honoring the stable-key contract.
- Large backlog: due/new caps keep daily workload bounded.
- Lapse spiral: `again` should penalize but not permanently bury the card.
- Clock skew: negative elapsed intervals clamp to zero.
- Quota failure: save returns `{ ok: false }` and does not affect sailing or lessons.

## Test Strategy

Run test-first for the scheduler module:

1. Add failing unit tests in `src/review/__tests__/srs.test.ts`.
2. Implement `src/review/srs.ts`.
3. Run focused tests: `npm test -- src/review/__tests__/srs.test.ts`.
4. Run full verification: `npm test`, `npm run build`, `npm run lint`.

No browser test is required for this issue unless implementation adds UI. If UI is added despite this plan, run a browser smoke for the affected route and update this plan before execution continues.

## Rollout And Compatibility

This is additive. Existing persisted progress, drill results, and review candidates remain valid. There is no database migration and no production schema concern. If a user has existing `first-tack:review:*` candidates, the new scheduler starts producing queue items from them immediately.

## Outcome

Shipped in PR #19: `https://github.com/zmcray/first-tack/pull/19`.

Implemented an additive FSRS-lite scheduler in `src/review/srs.ts` with isolated `first-tack:srs:*` persistence, due/new queue selection, atomic/scenario genre derivation, soft lapse penalties, review-rating summaries, and storage failure hardening. Added focused unit coverage in `src/review/__tests__/srs.test.ts`.

Verification:

- `npm test -- src/review/__tests__/srs.test.ts` passed (12 tests).
- `npm test` passed (435 tests).
- `npm run build` passed with the existing Vite chunk-size warning.
- `npm run lint` passed with the existing `react-hooks/exhaustive-deps` warning in `src/lessons/blocks/CheckpointBlock.tsx`.
- PR checks passed: Vercel and Vercel Preview Comments.

Residuals filed: none.

## CEO Review

Mode: HOLD SCOPE.

Verdict: The 10-star version is a complete adaptive review experience, but the right MCR-177 slice is the scheduler contract. Expanding into review UI, mastery stages, or LLM-generated content would blur ownership with MCR-178 and MCR-181 and slow the open-issues burn-down. The valuable product move is to make every emitted mistake schedulable with a bounded workload today.

Accepted scope decisions:

- Keep the daily workload cap and two-genre behavior as first-class acceptance criteria.
- Treat the absent local PRD as non-blocking because the Linear issue plus MCR-176 code comments define the build contract.
- Do not add review UI in this issue.

Deferred:

- Review-session interface.
- Mastery map.
- LLM card wording.

## Engineering Review

Verdict: ENG CLEARED after constraining the implementation to a pure scheduler module with isolated persistence.

Findings folded into the plan:

- Scheduler state must not be stored inside `ReviewCards`; separate versioning avoids widening the producer contract.
- Queue generation must be read-only; browsing due cards should not mutate localStorage.
- Due cards must sort ahead of new candidates so the daily cap does not starve scheduled reviews.
- Lapse handling must be soft; resetting stability to zero would make repeated beginner mistakes feel punitive.
- Tests must cover corrupt storage and quota behavior because every existing persistence module has that guarantee.

Required test plan artifact:

- Pure unit coverage in `src/review/__tests__/srs.test.ts`.
- Full repo verification with `npm test`, `npm run build`, and `npm run lint`.

## GSTACK REVIEW REPORT

| Run | Status | Findings | Notes |
|---|---|---:|---|
| CEO Review | clean | 0 unresolved, 0 critical gaps | HOLD SCOPE. Scheduler contract only; UI/mastery/LLM deferred. |
| Eng Review | clean | 0 unresolved, 0 critical gaps, 5 findings folded | Separate store, read-only queue builder, due-first ordering, soft lapse, persistence tests. |

**VERDICT:** CEO + ENG CLEARED — ready to implement MCR-177 within the scheduler-only scope.

**Unresolved decisions:** none
