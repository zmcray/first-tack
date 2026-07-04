---
Created: 2026-06-27T14:23:19Z
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-178
Linear Branch: none
Task: Mastery model derived from lesson attempts, drill results, and review-card signals
---

# MCR-178 Mastery Model

## Source

Linear is currently unavailable (`token_expired`), so this plan uses the best local fallback source:

- `PROJECT.md` names MCR-178 as the next M3 mastery work after MCR-177.
- Lesson progress, drill results, tutor rungs, and review-card candidates already carry MCR-178-facing tags and comments.
- Existing archived plans say MCR-178 should consume those contracts without reshaping them.

## Problem

First Tack records the signals needed for mastery but has no derived mastery model yet. Downstream adaptive behavior needs a stable, pure read model that can answer which sub-skills are strong, shaky, or unobserved without adding a migration or rewriting existing stores.

## Acceptance Criteria

- Add a pure mastery module that derives skill mastery from:
  - lesson checkpoint attempts, including `tutorRung` as a weaker earned-correct signal;
  - drill results, including passed/failed attempts and gap evidence;
  - review-card candidates tagged with `subSkill` or `misconceptionId`.
- Keep the model derived and migration-free: no new localStorage schema, no writes.
- Use stable existing ids (`SubSkillId`, checkpoint ids, drill sub-skills, review card tags).
- Return deterministic skill summaries with evidence counts, score, level, and next action.
- Handle missing/older data defensively.
- Cover the scoring rules with focused unit tests.

## Plan

1. Inspect the lesson/drill/review schemas and test fixtures.
2. Add test-first coverage for mastery scoring from checkpoint attempts, tutor-rung weighting, drill pass/fail evidence, review-card weakness signals, and empty inputs.
3. Implement `src/mastery/` as a pure module with no browser IO.
4. Export the module through a small index so later UI/adaptive feedback can consume it.
5. Run focused tests, full tests, build, and lint.

## Self-Review

- Feasibility: all required evidence already exists in pure data contracts.
- Scope: pure read model only; no UI, no gating, no adaptive fade wiring, no persistence.
- Security/data: no auth, network, server, or migration surface.
- Failure modes: missing tags or legacy attempts must reduce confidence rather than throw.
- Rollback: remove `src/mastery` and tests; no stored data is changed.

## Outcome

- Added `src/mastery` as a pure read model over existing lesson progress, drill result, and review-card stores.
- Preserved the no-migration constraint: the model writes nothing and accepts explicit checkpoint/misconception mappings for stable existing ids.
- Covered empty inputs, first-try checkpoint mastery, tutor-assisted correct weighting, drill pass/fail evidence, review-card weakness, misconception mapping, unmapped legacy data, and narrowed summaries.
- Verification: focused mastery tests, full `npm test`, `npm run build`, and `npm run lint` passed; lint still reports the pre-existing `CheckpointBlock.tsx` hook dependency warning.
