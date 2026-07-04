---
Created: 2026-06-27T20:33:00Z
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-180
Linear Branch: zack/mcr-180-progressive-control-unlocking
Task: Unlock sailing controls progressively from lesson completion
---

# MCR-180 Progressive Control Unlocking

## Scope

The earlier fallback PR gated lessons by `Lesson.requires`. That is useful
groundwork, but MCR-180 asks for lesson completion to unlock controls. This plan
keeps the lesson prerequisites and adds action-level control gating.

## Acceptance Criteria

- Define a pure control-unlock policy from completed lessons.
- Unlock one control group per lesson:
  - Lesson 1: tiller/rudder.
  - Lesson 2: main sheet keys.
  - Lesson 3: jib sheet keys.
- Filter locked keyboard actions before they reach the sim.
- Surface locked/unlocked control groups in the free-sail HUD.
- Keep non-sailing actions (navigation, wind cues, relaunch) unaffected.
- Cover the pure policy and controls handle with focused tests.

## Self-Review

- Feasibility: existing progress persistence already records lesson completion.
- Scope: no schema migration; control filtering is in-memory per free-sail mount.
- Failure modes: locked keys are ignored, not queued; returning from Lessons
  remounts Free Sail and reloads current progress.
- Rollback: remove the policy/predicate and HUD indicators; persisted progress is
  untouched.

## Outcome

- Added `src/app/controlUnlocks.ts` as the lesson-completion policy.
- Extended `createControls` with an optional action-unlock predicate.
- Applied the predicate in Free Sail and exposed the state in the HUD.
- Preserved PR #27's lesson prerequisite gating and superseded it with the full
  MCR-180 scope.
- Verification: focused unlock/control tests, full `npm test`, `npm run build`,
  and `npm run lint` passed. Lint still reports the pre-existing
  `CheckpointBlock.tsx` hook dependency warning.
