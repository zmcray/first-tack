---
Created: 2026-06-27T10:47:00-04:00
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-181
Linear Branch: feat/mcr-181-tutor-prereqs
Task: Make the tutor strategy boundary serializable and abort/timeout-ready
---

# MCR-181 Tutor Prerequisites

Linear is currently unavailable to this Codex session (`token_expired`), so this plan uses the local residual from `docs/plans/archive/plan-2026-06-15-socratic-tutor-engine.md`: MCR-181 needs an await timeout/`AbortSignal` path and a serializable `TutorContext` before a live LLM adapter can be added safely.

## Plan

- Replace the strategy-facing checkpoint payload with a serializable checkpoint projection: ids, prompt text, option-label text, structured question fields, expectations, misconceptions, and authored tutor ladder strings.
- Keep `matchMisconception` usable by both the UI path and the serialized tutor path.
- Add a `TutorRequestOptions` contract with optional `AbortSignal` and timeout metadata.
- Add a `requestTutorMove` wrapper that rejects on abort/timeout so the checkpoint panel cannot hang behind an unresponsive live strategy.
- Thread the wrapper through `CheckpointBlock`, aborting an in-flight tutor request on unmount or superseding submit.

## Outcome

Shipped as PR #26.

- `src/lessons/tutor.ts` now exports `serializeTutorCheckpoint`, `createTutorContext`, `TutorRequestOptions`, and `requestTutorMove`.
- `TutorStrategy.next` now receives a JSON-safe `TutorContext` and optional request controls.
- `CheckpointBlock` now calls the strategy through `requestTutorMove` with an `AbortController` and an 8s timeout.

## Verification

- `npm test -- src/lessons/__tests__/tutor.test.ts` failed first, then passed after implementation.
- `npm test -- src/lessons/__tests__/tutor.test.ts src/lessons/__tests__/checkpointSession.test.ts src/lessons/__tests__/checkpoint.test.ts src/lessons/__tests__/validate.test.ts`
- `npm run build`
- `npm test`
- `npm run lint` (passes with the pre-existing `react-hooks/exhaustive-deps` warning in `src/lessons/blocks/CheckpointBlock.tsx`)
