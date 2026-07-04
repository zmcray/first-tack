---
Created: 2026-06-27T20:26:00Z
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-178
Linear Branch: zack/mcr-178-mastery-model-progress-map
Task: Complete mastery model with visible progress map and lesson-completion drill gating
---

# MCR-178 Mastery Model / Progress Map

## Scope

MCR-178 is not complete with a pure read model alone. The issue asks for named
mastery stages, a progress map, and drill gating from lesson completion. This
plan keeps the existing pure model from PR #22 and adds the missing consumers.

## Acceptance Criteria

- Keep mastery derived from existing lesson progress, drill results, and review
  cards; do not add new persistence or migrations.
- Add named mastery stages suitable for a WaniKani-style progress map while
  preserving the existing `level` contract.
- Map shipped course checkpoint and misconception ids to stable sub-skills.
- Render a compact progress map on the Lessons table of contents.
- Gate standalone drills from lesson completion and show locked states in the
  drill catalog.
- Cover mapping and gating with focused unit tests.

## Self-Review

- Feasibility: all required source signals already exist locally.
- Scope: no new network, auth, server, or persistence surface.
- Failure modes: unmapped legacy evidence remains reported by the read model;
  locked drills remain visible rather than disappearing.
- Rollback: remove the new mastery/gating consumers and tests; persisted data is
  untouched.

## Outcome

- Preserved PR #22's pure derived mastery read model and added learner-facing
  named stages.
- Added the shipped course checkpoint/misconception mapping and lesson progress
  rows for the Lessons table of contents.
- Added drill unlock derivation from lesson completion, applied in the drill
  catalog and the direct lesson-to-drill route.
- Verification: focused mastery/unlock tests, full `npm test`, `npm run build`,
  and `npm run lint` passed. Lint still reports the pre-existing
  `CheckpointBlock.tsx` hook dependency warning.
