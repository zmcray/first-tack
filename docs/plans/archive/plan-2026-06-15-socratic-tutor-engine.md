---
Created: 2026-06-15
Flow: design
Linear Project: First Tack
Linear Issue: MCR-174
Linear Branch: zack/mcr-174-socratic-tutor-engine
Task: Socratic tutor engine — AutoTutor pump>hint>prompt>tell ladder over checkpoints, pluggable for live LLM
---

# feat: Socratic tutor engine (MCR-174)

> **Revision note (2026-06-15):** hardened after the `/plan-eng-review` architecture pass + Codex outside voice. Folded: an **async** `TutorStrategy` contract (survives the MCR-181 LLM swap), **string-typed** move text (LLM-clean, loggable boundary), the strategy seam **threaded through `LessonView`/`LessonPlayer`** now, an optional **`tutorRung`** on `CheckpointAttempt` so MCR-178 mastery gets clean signal, a pure **`checkpointSession` reducer** so the async component is testable without jsdom, hardened validation (correct-answer / kind-mismatch / duplicate-ownership triggers), anti-bottom-out (a changed selection is required to climb), and the factual correction that 5 of 9 checkpoints carry misconception text.

## Summary

Build the **Socratic tutor engine**: a pure, pluggable `TutorStrategy` that sits on top of the existing `scoreCheckpoint` and drives a **pump → hint → prompt → tell** ladder (≤4 turns, no one-click bottom-out) when a learner answers a checkpoint wrong. A wrong answer that matches a known misconception gets targeted remediation; otherwise the learner climbs a generic ladder toward the expectation. The strategy is **async** (`next(ctx) → Promise<TutorMove>`) and returns **serializable strings**, so MCR-181's live LLM drops in behind the same contract with no UI or scoring change. `CheckpointBlock` renders the engine's moves over a pure `checkpointSession` reducer, and keeps today's single-shot behavior for checkpoints that carry no tutor content.

This is `flow:design` because it **finalizes the reserved EMT contract** in `src/lessons/schema.ts` that four downstream issues (MCR-178 mastery, MCR-176/177 review cards, MCR-181 LLM tutor) bind to. The contract shape is the hard-to-reverse surface; the runtime is small.

## Problem Frame

The lessons engine (MCR-175) ships checkpoints with single-shot Check/retry feedback — a wrong answer gets a flat "Not quite — try again." The PRD's differentiator ("coaches like an instructor; misconception targeting no competitor has") needs the checkpoint to *respond like a tutor*: elicit reasoning, nudge, sharpen, and only then tell — and to recognize the specific wrong idea behind a wrong answer. The schema already **reserves** `expectations?` / `misconceptions?` slots (typed `{id, text}`, read by nothing in v1); **5 of the 9** checkpoints in lessons 1–3 carry authored misconception text today (`l1-cp-halyard`, `l1-cp-windward`, `l2-cp-beam`, `l3-cp-nogo`, `l3-cp-tack`), two carry only an expectation, and two carry neither. What's missing is the link from a *wrong answer* to the misconception that explains it, the authored hint ladder, the engine that sequences it, and the UI that renders it.

---

## Requirements

### Engine & contract

- R1. A checkpoint may carry an authored ladder (pump → hint → prompt → tell) toward its expectation; the engine serves one rung per wrong attempt in order.
- R2. The first wrong answer receives a reflective pump ("What makes you say that?") before any correction.
- R3. No one-click bottom-out: the correct answer is revealed only at the `tell` rung, capped at 4 tutor turns; a learner cannot climb by resubmitting the identical wrong answer (advancing a rung requires a changed selection).
- R4. A wrong answer that matches a known misconception receives that misconception's targeted remediation at the hint/prompt rung.
- R5. The tutor is pluggable: a live LLM (MCR-181) can implement the same **async** `TutorStrategy` contract, injected from the lesson surface, with no change to checkpoint scoring or the shipped components.

### Integration & safety

- R6. `scoreCheckpoint` remains the single authority for correctness; the tutor acts only on a wrong answer and never decides correctness. Correctness (and the recorded attempt) are determined synchronously and never depend on the tutor resolving.
- R7. Checkpoints with no authored tutor content keep the current single-shot Check/retry behavior (graceful fallback).
- R8. Lesson-completion derivation is unchanged. `CheckpointAttempt` gains exactly one optional, backward-compatible field (`tutorRung`); `PROGRESS_VERSION` is unchanged and pre-existing persisted data stays valid.
- R9. Misconception triggers reference stable option ids / valid sim bands; a validation guard fails the build on a dangling, correct-answer, kind-mismatched, or duplicated trigger.

### Mastery signal & content

- R10. Each recorded attempt captures the deepest tutor rung reached at that moment (`tutorRung`), so MCR-178 can distinguish an earned-correct from a told-after-`tell` answer.
- R11. The 9 existing checkpoints (lessons 1–3) are authored with tutor ladders; the 5 that carry a known misconception get at least one targeted remediation (proof of the engine + PRD success criterion "at least 1 targeted misconception").

---

## Key Technical Decisions

- KTD-1. **Async, pure `TutorStrategy` injected into a thin component.** `next(ctx): Promise<TutorMove>` lives in `src/lessons/tutor.ts` (pure, no DOM). `scriptedTutor` resolves instantly (`Promise.resolve`); MCR-181's LLM resolves over the network. The component calls `next()` *only* on a wrong answer (precondition: `score.correct === false`), `await`s it, and is loading/error/unmount-safe. Async is locked now so the MCR-181 swap is a pure addition, not a breaking contract change.
- KTD-2. **Rung maps 1:1 to wrong-attempt count.** Turn 1 → pump, 2 → hint, 3 → prompt, 4 → tell. `tell` is the floor: turn ≥4 returns `tell` with `isFloor: true`. A rung only advances on a wrong attempt whose selection *differs* from the last wrong selection — this enforces the 4-turn cap *and* "no bottom-out" (the answer is never reached by hammering one wrong option).
- KTD-3. **The contract is string-typed and additive.** Authored ladder rungs and `remediation` are `string` (not `ReactNode`): LLM-clean, loggable, and validatably non-empty; rich teaching stays in prose/diagram blocks. Extend `Misconception` with optional `triggers` (`optionIds` / `bands`) + `remediation`; add optional `tutor: TutorLadder` to `Checkpoint`; add a literal `TutorRung` union; add optional `tutorRung?: TutorRung` to `CheckpointAttempt`. Existing `{id, text}` content stays valid. Satisfies `erasableSyntaxOnly` (literal union, no enum) and `verbatimModuleSyntax` (type-only imports).
- KTD-4. **Matching keys on stable ids; validation is strict.** Triggers hold stable option ids / sim `PointOfSail` bands (never an array index). The guard rejects a trigger that (a) references a missing id/band, (b) references the *correct* answer (dead config — the tutor never runs on a correct answer), (c) mismatches the question kind (`bands` on a choice question, `optionIds` on point-of-sail), or (d) is claimed by two misconceptions. On a legitimately ambiguous match, precedence is first-in-array; (d) makes that deterministic by construction.
- KTD-5. **Ladder turn is ephemeral; one optional field persists.** The wrong-attempt count driving the ladder is in-memory component state for this mount (a mid-checkpoint reload resets it). The only persisted change is `CheckpointAttempt.tutorRung` — additive and optional, so the MCR-178/176/177 bindings stay backward-compatible and completion logic is untouched.
- KTD-6. **No jsdom: a pure `checkpointSession` reducer carries the state machine.** The async + ladder logic is non-trivial, so it lives in a pure reducer (`src/lessons/checkpointSession.ts`) — `select`, `submit`, `tutorMoveResolved`, `tutorMoveFailed` actions over `{selected, score, turn, move, status, lastWrongSelected}` — fully node-testable, mirroring `progressReducer`. `CheckpointBlock` becomes a thin dispatcher that owns only the `await` and DOM, verified live.
- KTD-7. **React rendering stays outside the strategy.** The strategy returns a serializable `TutorMove` (`{rung, text: string, matchedMisconceptionId?, isFloor}`); the component renders it. No JSX crosses the strategy boundary, which is what keeps an LLM (or a logger, or a future server tutor) able to satisfy the same contract.

---

## High-Level Technical Design

The ladder as a state machine (each transition is one "Check" press on a *changed* selection):

```mermaid
stateDiagram-v2
  [*] --> Answering
  Answering --> Correct: score = correct
  Answering --> Pump: wrong (turn 1)
  Pump --> Correct: re-answer correct
  Pump --> Hint: wrong, changed pick (turn 2)
  Hint --> Correct: re-answer correct
  Hint --> Prompt: wrong, changed pick (turn 3)
  Prompt --> Correct: re-answer correct
  Prompt --> Tell: wrong, changed pick (turn 4)
  Tell --> Correct: pick the revealed answer
  Tell --> Tell: still wrong (floor, no new move)
  Correct --> [*]: attempt recorded with tutorRung, checkpoint locked
```

The async submit path — score and record synchronously; tutor is best-effort:

```mermaid
flowchart TB
  S[Learner Checks a changed selection] --> SC{scoreCheckpoint correct?}
  SC -->|yes| V[record attempt + tutorRung; Starboard; lock]
  SC -->|no| RA[record wrong attempt synchronously]
  RA --> L[status = awaitingTutor; disable Check]
  L --> N["await strategy.next(ctx)"]
  N -->|resolves| MV[dispatch tutorMoveResolved → show rung text]
  N -->|rejects / stale| ER[dispatch tutorMoveFailed → generic coach line]
  MV --> A[re-answer enabled]
  ER --> A
```

Directional contract sketch (shapes, not final signatures):

```text
TutorRung = 'pump' | 'hint' | 'prompt' | 'tell'

TutorLadder { pump?: string; hint: string; prompt: string; tell: string }
  // pump defaults to "What makes you say that?" when omitted

Misconception {
  id; text;
  triggers?: { optionIds?: OptionId[]; bands?: PointOfSail[] }   // wrong answers only
  remediation?: string
}

CheckpointAttempt { ...existing; tutorRung?: TutorRung }          // additive, optional

TutorContext { checkpoint; answer; score; turn /* 1-based wrong count */ }
TutorMove    { rung: TutorRung; text: string; matchedMisconceptionId?; isFloor }
TutorStrategy { next(ctx: TutorContext): Promise<TutorMove> }     // scriptedTutor (v1) | llmTutor (MCR-181)
```

---

## Implementation Units

### U1. Finalize the EMT contract + vertical-slice one checkpoint

- **Goal:** Settle the hard-to-reverse contract in `schema.ts` and prove its shape on one real checkpoint before any engine code (MCR-175's "vertical-slice the first consumer early" learning).
- **Requirements:** R1, R3, R4, R8, R10, KTD-3.
- **Dependencies:** none.
- **Files:** `src/lessons/schema.ts`; `src/lessons/content/lesson-01-boat-and-language.tsx` (author the `l1-cp-halyard` ladder + misconception trigger as the slice); `src/lessons/__tests__/content.test.ts` (extend, see U6).
- **Approach:** Add `TutorRung` literal union. Add `TutorLadder` (`pump?: string`, required `hint`/`prompt`/`tell: string`). Extend `Misconception` with optional `triggers` (`optionIds?: readonly OptionId[]`, `bands?: readonly PointOfSail[]`) and `remediation?: string`. Add optional `tutor?: TutorLadder` to `Checkpoint` and optional `tutorRung?: TutorRung` to `CheckpointAttempt`. Keep `expectations?` unchanged. Rewrite the EMT doc comment so it reads finalized, not reserved, and note `PROGRESS_VERSION` stays 1 (additive optional field). `PointOfSail` imported type-only from `../sim`; mirror the band union locally if a circular-import risk appears.
- **Patterns to follow:** existing reserved-slot comments and literal-union style in `schema.ts`; the ID-stability contract.
- **Test scenarios:** `Test expectation: none for the type-only changes` — types carry no runtime behavior; the sliced `l1-cp-halyard` ladder is exercised by U6's content/validation test.
- **Verification:** `tsc -b` clean; the authored slice type-checks against the new contract.

### U2. Pure async tutor engine (`scriptedTutor`)

- **Goal:** The sequencing + misconception-matching + floor logic behind the async `TutorStrategy`.
- **Requirements:** R1, R2, R4, R5, R6, KTD-2, KTD-4, KTD-7.
- **Dependencies:** U1.
- **Files:** `src/lessons/tutor.ts`; `src/lessons/__tests__/tutor.test.ts`.
- **Approach:** Define `TutorContext`, `TutorMove`, `TutorStrategy` (`next(ctx): Promise<TutorMove>`), and `scriptedTutor` (resolving instantly). Precondition: callers pass `score.correct === false`. Logic: clamp `turn` to rung order `[pump, hint, prompt, tell]`; resolve `pump` to default text when unauthored; at `hint`/`prompt`, if the wrong answer matches a misconception's `triggers` (first match wins; option id for choice kinds, sim band for point-of-sail) and it has `remediation`, return that with `matchedMisconceptionId`; else the generic ladder rung; at `tell` (and beyond), return `tell` with `isFloor: true`. Returns only serializable strings — no React import.
- **Execution note:** Write the failing tests first — pure and central, fully TDD-able.
- **Patterns to follow:** `scoreCheckpoint` (pure, exhaustive switch, `assertNever`); the repo's pure-module test style.
- **Test scenarios:**
  - `await`ed: returns `pump`/`hint`/`prompt`/`tell` at turns 1/2/3/4 in order.
  - `tell` is the floor: turns 5+ resolve `tell` with `isFloor: true`; turns 1–3 are `isFloor: false`.
  - Default pump text when `tutor.pump` omitted; authored pump used when present.
  - A wrong `optionId` in `triggers.optionIds` resolves `matchedMisconceptionId` + the `remediation` string at the hint rung; same for a `band` in `triggers.bands`.
  - No-match wrong answer → generic ladder rung, `matchedMisconceptionId` undefined.
  - Two misconceptions could match → first-in-array wins (deterministic precedence).
  - Matched misconception with no `remediation` → generic rung, match still recorded.
  - Pluggability: a hand-written async fake `TutorStrategy` satisfies the interface and resolves a `TutorMove` the contract accepts.
- **Verification:** `npm run test` green for `tutor.test.ts`; `tsc -b` clean.

### U3. Validation guard for tutor content

- **Goal:** Fail the build on authored tutor content that would silently misbehave.
- **Requirements:** R9, KTD-4.
- **Dependencies:** U1.
- **Files:** `src/lessons/validate.ts`; `src/lessons/__tests__/validate.test.ts`.
- **Approach:** For any checkpoint with `tutor` or misconception `triggers`, report an error when: a `triggers.optionIds` entry is not a real option id (or a `triggers.bands` entry is not a valid `PointOfSail`); a trigger references the **correct** answer (dead config); a trigger kind mismatches the question kind (`bands` on choice, `optionIds` on point-of-sail); the same option id/band is claimed by **two** misconceptions; or a present `tutor` ladder has an empty `hint`/`prompt`/`tell` (now a real check, since rungs are strings). Mirror MCR-175's "validate the inputs that select a graded outcome."
- **Execution note:** Test-first.
- **Patterns to follow:** `normalizeDiagramRef` / the `windRad` finite-guard in `validate.ts`.
- **Test scenarios:**
  - Trigger `optionId` absent from the question's options → error.
  - `triggers.bands` value outside the `PointOfSail` union → error.
  - Trigger pointing at the correct option/band → error.
  - `bands` on a choice question (or `optionIds` on point-of-sail) → error.
  - Same wrong option claimed by two misconceptions → error.
  - `tutor` ladder with an empty rung string → error.
  - Well-formed checkpoint (real wrong-answer ids, complete ladder) → passes.
  - Legacy checkpoint with neither `tutor` nor `triggers` → passes (no false positive).
- **Verification:** `validate.test.ts` green; validating the real course (via `content.test.ts`) reports zero errors.

### U4. Pure `checkpointSession` reducer

- **Goal:** Carry the async ladder state machine in a pure, node-testable reducer so the component stays thin (no jsdom).
- **Requirements:** R2, R3, R6, R10, KTD-2, KTD-5, KTD-6.
- **Dependencies:** U2.
- **Files:** `src/lessons/checkpointSession.ts`; `src/lessons/__tests__/checkpointSession.test.ts`.
- **Approach:** A pure reducer over state `{ selected, score, turn, move, status, lastWrongSelected }` where `status ∈ 'answering' | 'awaitingTutor' | 'showingMove' | 'locked'`. Actions: `select(id)`; `submit(score, answer)` — on correct → `locked`, stamping `tutorRung` = the deepest rung reached this session; on wrong → bump `turn` only if `selected !== lastWrongSelected`, set `awaitingTutor`, record `lastWrongSelected`; `tutorMoveResolved(move)` → `showingMove`; `tutorMoveFailed` → `showingMove` with a generic fallback line. The reducer decides *when* a rung advances and computes the `tutorRung` to persist; the component only performs the `await` and dispatches. Scoring is injected (the reducer never calls `scoreCheckpoint` itself — it receives the score), preserving R6.
- **Execution note:** Test-first; mirror `progressReducer`'s pure-reducer test style (freeze inputs, assert no mutation).
- **Patterns to follow:** `progressReducer` in `src/lessons/progress.ts`.
- **Test scenarios:**
  - Correct on first submit → `locked`, `tutorRung` undefined (no help needed).
  - Wrong → `awaitingTutor`, `turn` 1; `tutorMoveResolved` → `showingMove`.
  - Resubmitting the identical wrong selection does not bump `turn` (anti-bottom-out); a changed wrong selection does.
  - Climbing wrong→wrong→wrong (changed picks) reaches `turn` 4; further wrong stays 4.
  - Correct after reaching the `prompt` rung → `locked` with `tutorRung: 'prompt'` (deepest reached).
  - `tutorMoveFailed` → `showingMove` with the fallback line, Check re-enabled.
  - Reducer never mutates the input state (frozen-input assertion).
- **Verification:** `checkpointSession.test.ts` green; `tsc -b` clean.

### U5. CheckpointBlock async ladder UI + strategy threading

- **Goal:** Render the reducer's state as a calm coach exchange; thread the pluggable strategy from the lesson surface; keep single-shot behavior when no tutor content exists.
- **Requirements:** R3, R5, R6, R7, KTD-1, KTD-7.
- **Dependencies:** U2, U4.
- **Files:** `src/lessons/blocks/CheckpointBlock.tsx`; `src/lessons/LessonPlayer.tsx`; `src/lessons/LessonView.tsx`; `src/lessons/lessons.css`.
- **Approach:** `CheckpointBlock` drives the `checkpointSession` reducer. On submit it scores, records the attempt synchronously via `onAttempt` (with `tutorRung` from the reducer), and — when wrong and `checkpoint.tutor` is present — `await`s `strategy.next(ctx)`, dispatching `tutorMoveResolved` / `tutorMoveFailed`. While awaiting: disable Check, show a brief thinking state; ignore a resolve after unmount or after a newer submit (stale-guard via a request token). No reveal/skip button (R3); Check stays disabled until the selection changes (anti-bottom-out). Add an optional `tutor?: TutorStrategy` prop defaulting to module-level `scriptedTutor`, threaded `LessonView → LessonPlayer → CheckpointBlock` so MCR-181 injects an LLM strategy from one place with no further component edits. Checkpoints with no `tutor` keep today's single-shot path (R7). Echo the learner's wrong pick in the coach panel (PRD: not a phone tree).
- **Patterns to follow:** the current `CheckpointBlock` verdict/lock structure and `Affordance` fallback; `lesson-verdict`/`lesson-choice` CSS; the optional-prop-with-default seam.
- **Test scenarios:** `Test expectation: none (no jsdom).` Branch/transition logic is covered by U4's reducer tests; the component is the thin `await`+DOM shell, verified live.
- **Verification:** Live preview — a wrong answer shows the pump (after a brief thinking state); changed wrong picks climb hint → prompt → tell; a matched-misconception wrong answer shows targeted remediation; resubmitting the same wrong pick is blocked; a correct pick locks with Starboard; a forced `next()` rejection shows the fallback line, not a stuck UI. No-tutor checkpoints are unchanged. `tsc -b` + `npm run build` clean; existing lesson tests still green.

### U6. Author tutor ladders for the existing checkpoints

- **Goal:** Prove the engine across the real course and meet the PRD misconception-targeting criterion.
- **Requirements:** R4, R11.
- **Dependencies:** U1, U2 (author against the final contract); best done after U5 for live eyeballing.
- **Files:** `src/lessons/content/lesson-01-boat-and-language.tsx`, `src/lessons/content/lesson-02-where-is-the-wind.tsx`, `src/lessons/content/lesson-03-points-of-sail.tsx`; `src/lessons/__tests__/content.test.ts`.
- **Approach:** Author a `string` ladder (hint/prompt/tell toward the expectation; pump left to default unless a checkpoint-specific reflection reads better) for all 9 checkpoints. For the 5 with misconception text, add `triggers` + `remediation` binding each to the distractor option(s)/band(s) that reveal it. The 4 without misconceptions get an expectation-directed ladder (adding misconceptions to the two bare point-of-sail checkpoints is MCR-175 content scope, noted in Scope Boundaries). Pump copy pairs the reflective question with a concrete reconsider-nudge so it does not dangle as an unanswerable question (there is no free-text input). Restate existing lesson prose; invent no new sailing claims. Extend `content.test.ts` to assert every checkpoint has a well-formed ladder and that misconception-bearing checkpoints bind at least one trigger + remediation.
- **Patterns to follow:** the existing authored misconception text; the point-of-sail single-source-of-truth rule.
- **Test scenarios:**
  - Every checkpoint with a `tutor` ladder passes the U3 guard (validation over the real `course`).
  - Each authored trigger references a real wrong-answer option id / valid band (guard catches a broken fixture).
  - The 5 misconception-bearing checkpoints each bind at least one trigger + remediation (R11).
- **Verification:** `content.test.ts` green; live preview of one checkpoint per lesson shows targeted remediation on the intended wrong answer.

---

## Scope Boundaries

**In scope:** the async pure engine + threaded `TutorStrategy` seam, the finalized string-typed EMT contract (incl. optional `tutorRung`), the validation guard, the `checkpointSession` reducer, the `CheckpointBlock` ladder UI, and authoring ladders for the 9 existing checkpoints.

### Deferred to Follow-Up Work

- Live LLM `TutorStrategy` implementation (network, streaming, prompt design) — MCR-181 (M4+). The contract, async shape, and injection point are ready for it.
- Tutor ladders for lessons 4–9 + capstone — authored when those lessons exist.
- Adding misconception text to the two bare point-of-sail checkpoints (`l3-cp-close-hauled`, `l3-cp-beam`) — MCR-175 content scope; they ship with expectation-directed ladders here.
- MCR-178's *consumption* of `tutorRung` for mastery scoring — this plan only captures the signal.
- Persisting ladder turn state across a mid-checkpoint reload (the recorded attempts already persist; only the in-flight rung resets).

### Outside this product's identity

- Free-text answer input + NLP answer matching: v1 questions stay choice/band-based; the pump is a reflective re-prompt paired with a reconsider-nudge, not a free-text turn.
- Any network/API call in v1 — the scripted strategy resolves locally, zero API cost (PRD viability).

---

## Risks & Dependencies

- **Phone-tree / fake-dialogue feel** (PRD top usability risk; Codex flagged the un-answerable pump). Mitigation: pump copy pairs the reflective question with a concrete reconsider-nudge; coach panel echoes the learner's pick; ≤4 turns; verified live in U5/U6.
- **Async UX regressions** (loading flash, stale resolves, stuck panel). Mitigation: the `checkpointSession` reducer makes every transition node-testable (U4); the component adds only a stale-guard token + disabled-Check-while-awaiting, checked live.
- **Authoring burden** (PRD feasibility). Mitigation: only `hint`/`prompt`/`tell` are required; `pump` defaults; misconception text already exists for 5 of 9.
- **Contract churn downstream.** All additions are optional/additive and string-typed; `PROGRESS_VERSION` unchanged, so MCR-178/176/177/181 bindings stay backward-compatible.
- **Dependency:** builds entirely on MCR-175 (schema, `scoreCheckpoint`, `progress`, `CheckpointBlock`, `LessonPlayer`/`LessonView`, content 1–3) — all present on `main`.

---

## Sources & Research

- PRD `### Socratic tutor engine` — `~/Documents/Work/30_Projects/First-Tack/docs/strategy/2026-06-12-first-tack-v1-prd.md`.
- AutoTutor Expectation-Misconception Tailored (EMT) dialogue — expectation-directed hints with misconception-triggered corrections; the named pattern the PRD draws on.
- `src/lessons/schema.ts` — reserved EMT slots, ID-stability, `erasableSyntaxOnly`/`verbatimModuleSyntax`.
- `src/lessons/checkpoint.ts` — `scoreCheckpoint`, the correctness authority.
- `src/lessons/blocks/CheckpointBlock.tsx`, `src/lessons/LessonPlayer.tsx` — current single-shot UI + the seam to thread.
- `src/lessons/progress.ts` — `progressReducer` (the pure-reducer pattern U4 mirrors) + `CheckpointAttempt`.
- `docs/solutions/2026-06-14-lessons-engine-patterns.md` — no-jsdom convention, forward-compat-by-reservation, stable-ids, validate-the-graded-inputs, vertical-slice-the-first-consumer.

---

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | not run (prd-source; Caspian ran strategy) |
| Codex Review | `/codex review` (outside voice) | Independent 2nd opinion | 1 | issues_found | 17 raised; 9 substantive folded into plan |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | CLEAR | 9 issues, 0 critical gaps, 0 unresolved |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | not run (logic/contract change; coach-panel verified live in U5/U6) |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | — | not run |

**Step 0 (scope):** accepted as-is — 5→6 files, 1 new pure module, 0 new services; complexity gate did not trigger. No scope reduction.

**Findings (all folded into the plan above):**
- Architecture (P1): sync `next()` would not survive the MCR-181 LLM swap → contract is now **async** (`Promise<TutorMove>`).
- Architecture (P1): `ReactNode` is a poor LLM boundary → move text + ladder rungs are now **`string`** (KTD-7 keeps JSX out of the strategy).
- Architecture (P2): strategy injectable only at `CheckpointBlock` → **threaded through `LessonView`/`LessonPlayer`** (U5).
- Data (P2): attempts without tutor-depth pollute MCR-178 → optional **`tutorRung`** added to `CheckpointAttempt` (R10, KTD-5).
- Tests (P2): non-trivial async component had no CI coverage → extracted a pure **`checkpointSession` reducer** (U4), node-testable without jsdom.
- Validation (P2): hardened to reject correct-answer triggers, kind mismatches, and duplicate ownership; first-match precedence (U3, KTD-4).
- UX (P2): un-answerable pump + 4-click bottom-out → pump pairs with a reconsider-nudge; a **changed selection is required to climb** (R3, U6).
- Correctness (P2): "all 9 checkpoints carry misconception text" was wrong → corrected to **5 of 9** (Problem Frame, R11).

**Failure modes:** the one new async failure path (`strategy.next()` rejects or resolves stale) has explicit error handling (`tutorMoveFailed` → generic coach line) and the learner sees a fallback, not a stuck panel. No silent-failure critical gaps.

**Parallelization:** U1 (contract) is the root. After U1, **Lane A** `U2 → U4 → U5 → U6` (the tutor.ts → reducer → component → content spine) and **Lane B** `U3` (validate.ts, independent) run in parallel. U6 lands after U5 for live eyeballing.

**CODEX:** ran (read-only, `gpt-5.5`, high effort); 17 findings, 9 substantive absorbed, remainder were restatements or covered by existing plan items.

**CROSS-MODEL:** Claude review and Codex agree on the architecture; the only push-back on a prior decision (tutor-depth capture) was surfaced and resolved in favor of capturing it now.

**VERDICT:** ENG CLEARED — ready to implement.

NO UNRESOLVED DECISIONS

---

## Outcome

**Shipped** (2026-06-15, PR [#8](https://github.com/zmcray/first-tack/pull/8), In Review). All 6 units (U1–U6) implemented as planned; 8 commits, **307 tests** passing, `tsc`/`build`/`eslint` clean, browser-verified.

What the plan got right: the async + string-typed `TutorStrategy` contract, the pure `checkpointSession` reducer for no-jsdom testability, and the threaded seam all landed exactly as the eng review hardened them. What review added on top of the plan: a reducer self-guard against an in-flight double-submit, removal of a dead `state.score` field, empty-`pump` validation, and +11 pure-module tests. Live verification caught a React StrictMode liveness-ref bug that tests and types missed.

Residuals filed: [MCR-181](https://linear.app/mcraygroup/issue/MCR-181) (LLM-tutor prereqs: await timeout/AbortSignal + serializable `TutorContext`), [MCR-178](https://linear.app/mcraygroup/issue/MCR-178) (mastery `tutorRung` semantics), [MCR-243](https://linear.app/mcraygroup/issue/MCR-243) (band-label dedup). Learnings: `docs/solutions/2026-06-15-tutor-engine-patterns.md`.
