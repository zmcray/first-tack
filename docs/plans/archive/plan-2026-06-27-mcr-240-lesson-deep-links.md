---
Created: 2026-06-27T10:40:00-04:00
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-240
Linear Branch: feat/mcr-240-lesson-deep-links
Task: Add reload-safe lesson deep links as part of the lessons hardening residual
---

# MCR-240 Lesson Deep Links

Linear is currently unavailable to this Codex session (`token_expired`), so this plan uses the local MCR-240 residual from `docs/plans/archive/plan-2026-06-14-lessons-engine.md`: the lessons hardening group left `?view`-only navigation without specific lesson deep links.

## Plan

- Extend the pure `modeParam` URL boundary to serialize and parse `?view=lessons&lesson=<lesson-id>`.
- Lift the active lesson id from `LessonView` into `AppShell` so reload and browser back/forward restore the selected lesson.
- Keep lesson-id validation in the lazy lesson surface, avoiding lesson content imports in the default free-sail bundle.
- Preserve existing free-sail and drills URL behavior.

## Outcome

Shipped as PR #25.

- `src/lessons/modeParam.ts` now supports lesson ids only on lessons routes.
- `src/app/AppShell.tsx` owns the lesson route id and updates it on `pushState`/`popstate`.
- `src/lessons/LessonView.tsx` is controlled by the route lesson id and records visits when a valid lesson opens.
- Direct deep-link server response was checked at `http://127.0.0.1:3001/?view=lessons&lesson=lesson-02-where-is-the-wind`.

## Verification

- `npm test -- src/lessons/__tests__/modeParam.test.ts` failed first, then passed after implementation.
- `npm test -- src/lessons/__tests__/modeParam.test.ts src/lessons/__tests__/progress.test.ts src/lessons/__tests__/checkpoint.test.ts src/lessons/__tests__/validate.test.ts`
- `npm run build`
- `npm test`
- `npm run lint` (passes with the pre-existing `react-hooks/exhaustive-deps` warning in `src/lessons/blocks/CheckpointBlock.tsx`)
- `curl -I --max-time 10 'http://127.0.0.1:3001/?view=lessons&lesson=lesson-02-where-is-the-wind'`

Browser automation note: the Node REPL browser path was unavailable in this session (`missing field sandboxPolicy`), so the live check was limited to the dev-server route response plus unit/build coverage.
