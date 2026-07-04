---
Created: 2026-06-27T10:52:00-04:00
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-180
Linear Branch: feat/mcr-180-lesson-unlocks
Task: Gate lessons by reserved `Lesson.requires` prerequisites
---

# MCR-180 Lesson Unlocks

Linear is currently unavailable to this Codex session (`token_expired`), so this plan uses the local downstream slot documented in `docs/plans/archive/plan-2026-06-14-lessons-engine.md`: MCR-180 gates lesson unlocks on `Lesson.requires`, not mutable presentation order.

## Plan

- Add a pure unlock helper that checks each lesson's `requires` list against completed progress.
- Add explicit requirements: lesson 2 requires lesson 1; lesson 3 requires lesson 2.
- Disable locked lessons in the table of contents and skip locked lessons in next navigation.
- Keep previous navigation available and preserve progress completion semantics.

## Outcome

Shipped as PR #27.

- `src/lessons/unlocks.ts` owns the pure prerequisite logic.
- `LessonView` blocks locked lessons from opening and shows locked state in the TOC.
- Lessons 2 and 3 now declare their prerequisites using the reserved schema field.

## Verification

- `npm test -- src/lessons/__tests__/unlocks.test.ts` failed first, then passed after implementation.
- `npm test -- src/lessons/__tests__/unlocks.test.ts src/lessons/__tests__/content.test.ts src/lessons/__tests__/progress.test.ts src/lessons/__tests__/validate.test.ts`
- `npm run build`
- `npm test`
- `npm run lint` (passes with the pre-existing `react-hooks/exhaustive-deps` warning in `src/lessons/blocks/CheckpointBlock.tsx`)
- `curl -I --max-time 10 'http://127.0.0.1:3001/?view=lessons'`
