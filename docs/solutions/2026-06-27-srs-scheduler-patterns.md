---
date: 2026-06-27
type: architecture
issue: MCR-177
module: src/review/
tags: [srs, localStorage, pure-reducer, queue-selection, review-cards, forward-compat-contract]
---

# FSRS-lite scheduler patterns (MCR-177)

MCR-177 adds the scheduler consumer for the MCR-176 review-card producer. Read this before changing `src/review/srs.ts`, adding a review UI, or building MCR-178 mastery against scheduler state.

## What worked

- **Keep producer and scheduler stores separate.** `first-tack:review:*` remains the observed-mistake candidate store; `first-tack:srs:*` owns due dates, difficulty, stability, lapses, and rating counts. That lets future scheduler migrations happen without widening or breaking the producer contract.
- **Queue building is read-only.** `buildReviewQueue` derives due/new items from candidates plus schedule state without writing localStorage. Browsing a future review surface should not mutate state; only an explicit review rating should.
- **Due first, new second.** The daily cap is enforced after sorting due cards ahead of new candidates. New cards fill remaining capacity and are sorted by recurrence signal (`occurrences`, `lastAt`) so repeated mistakes surface before one-offs.
- **Store rating summaries, not an event log.** `ratingCounts`, `reviewCount`, `lapseCount`, `lastRating`, and elapsed days are enough for product decisions without growing an unbounded per-card history.

## Pitfalls avoided

- **Do not reset history on lapse.** `again` schedules soon and lowers stability, but preserves review count and prior ratings. Beginner mistakes should feel recoverable, not like starting over.
- **Do not schedule orphaned keys.** If a schedule entry has no current candidate, the queue ignores it. The stable-key contract avoids this in normal operation; the guard handles old localStorage after content changes.
- **Do not make MCR-177 a UI project.** The scheduler exposes metadata a future UI can render, but this issue deliberately stops at the queue contract. Mastery, LLM wording, and review-session UX stay separate.

## Reusable pattern

For local adaptive-learning consumers, use:

1. Stable producer key.
2. Isolated consumer store.
3. Pure reducer for state transitions.
4. Read-only selector for display queues.
5. Injectable storage/clock with corruption backup and quota-safe writes.
