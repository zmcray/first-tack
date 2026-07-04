---
Created: 2026-06-27T11:00:00-04:00
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-194
Linear Branch: feat/mcr-194-lesson-dom-wiring-test
Task: Add DOM coverage for lesson player progress wiring
---

# MCR-194 Lesson DOM Wiring Test

Linear is currently unavailable to this Codex session (`token_expired`), so this plan uses the local residual documented in `docs/plans/archive/plan-2026-06-14-lessons-engine.md`: the React lesson-player wiring was browser-verified because jsdom was not installed.

## Plan

- Add the minimal jsdom test environment dependency for component-level DOM tests.
- Add a focused `LessonView` integration test that mounts the real component, opens a lesson from the table of contents, answers a checkpoint, and verifies the persisted progress payload.
- Keep the rest of the test suite in the default node environment; use per-file jsdom only.

## Outcome

Shipped as PR #28.

- `jsdom` is now a dev dependency.
- `src/lessons/__tests__/LessonView.dom.test.tsx` covers the real React wiring from lesson open through checkpoint attempt persistence.
- The test installs a local `window.localStorage` fake because this Vitest/jsdom worker does not expose storage by default.

## Verification

- `npm test -- src/lessons/__tests__/LessonView.dom.test.tsx` failed first because `jsdom` was missing, then passed after implementation.
- `npm test -- src/lessons/__tests__/LessonView.dom.test.tsx src/lessons/__tests__/progress.test.ts src/lessons/__tests__/checkpointSession.test.ts src/lessons/__tests__/checkpoint.test.ts`
- `npm run build`
- `npm test`
- `npm run lint` (passes with the pre-existing `react-hooks/exhaustive-deps` warning in `src/lessons/blocks/CheckpointBlock.tsx`)
