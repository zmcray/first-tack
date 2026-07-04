---
Created: 2026-06-27T20:38:00Z
Flow: design
Linear Project: First Tack
Linear Issue: MCR-181
Linear Branch: zack/mcr-181-live-llm-tutor-plug-in
Task: Add a live Claude tutor adapter behind the existing TutorStrategy contract
---

# MCR-181 Live LLM Tutor Plug-In

## Scope

Ship a live Claude tutor path without exposing secrets in the browser. Keep the
scripted tutor as the deterministic offline fallback. Preserve PR #26's
serializable context and abort/timeout request controls.

## Architecture Decisions

- Client code gets a `TutorStrategy` adapter that POSTs `TutorContext` to
  `/api/tutor`.
- The serverless function reads `ANTHROPIC_API_KEY` server-side and calls Claude's
  Messages API. No API key is stored in localStorage, query params, or Vite env
  client bundles.
- `VITE_TUTOR_PROVIDER=claude` enables the live tutor. Any missing env,
  non-2xx response, malformed response, abort, or timeout falls back through the
  existing checkpoint failure path.
- The API returns the existing `TutorMove` shape only: rung, text, optional
  misconception id, and floor flag.
- The model prompt is constrained to the current checkpoint context,
  misconception model, wrong answer, correct answer, and current Socratic rung.

## Test Plan

- Unit-test the Claude client strategy request/response and abort propagation.
- Unit-test the serverless handler for method validation, missing API key, and
  a successful Anthropic response using an injected fetch.
- Keep existing tutor serialization/timeout tests from PR #26.
- Run focused tutor/API tests, full tests, build, and lint.

## Failure Modes

- Missing server env: API returns 503; UI shows scripted fallback/error copy
  rather than hanging.
- Anthropic outage or malformed response: API returns 502; client strategy
  rejects; `requestTutorMove` failure path handles it.
- Slow response: existing timeout/abort path cancels the request.
- Prompt injection from authored content: server prompt tells Claude to use only
  the supplied context and return JSON; response is parsed and bounded to one
  short tutor line.

## Outcome

- Preserved PR #26's serializable tutor context and timeout/abort request path.
- Added `src/lessons/claudeTutor.ts` as a live `TutorStrategy` client with
  scripted fallback.
- Added `api/tutor.ts` as the server-side Anthropic Messages API boundary using
  `ANTHROPIC_API_KEY` and optional `ANTHROPIC_MODEL`.
- Wired `VITE_TUTOR_PROVIDER=claude` in `AppShell` to activate the live adapter.
- Verification: focused tutor/API tests, full `npm test`, `npm run build`, and
  `npm run lint` passed. Lint still reports the pre-existing
  `CheckpointBlock.tsx` hook dependency warning.

## GSTACK REVIEW REPORT

| Run | Status | Findings |
|---|---|---|
| CEO Review | clear | Held PRD scope: live Claude behind same tutor contract, no product expansion. Rejected browser-key approach. |
| Eng Review | clear | Architecture uses serverless secret boundary, typed client strategy, explicit API failure modes, and focused tests. |

- **VERDICT:** CEO + ENG CLEARED — ready to implement.
- **Unresolved decisions:** 0
