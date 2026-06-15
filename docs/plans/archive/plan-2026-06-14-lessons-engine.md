---
Created: 2026-06-14
Flow: design
Linear Project: First Tack
Linear Issue: MCR-175
Linear Branch: zack/mcr-175-lessons-engine-9-lessons-capstone
Task: Lesson engine + content schema + lessons 1–3 (M2 slice of the 9-lesson ASA-101-spine course)
---

# feat: Lessons engine + content schema + lessons 1–3 [MCR-175]

> **Revision note (2026-06-14):** hardened after the `/plan-eng-review` architecture pass + Codex outside-voice. Folded: rich/namespaced progress with real migration, stable checkpoint-option ids + the question kinds lessons 1–3 actually need, honest reservation of the deferred (tutor/drill/unlock) slots, a vertical-slice lesson-1 in U1, and a set of correctness fixes (no-go boundary, font loading, storage-adapter injection, completion criteria, id-stability contract).

## Summary

Build the **lesson engine** — a validated, typed content schema plus a lesson-player surface that composes the existing `src/diagrams/*` teaching components — and author the first three lessons (terminology, wind awareness, points of sail). The schema is the binding contract that four downstream issues (MCR-174 Socratic tutor, MCR-172 drills, MCR-180 progressive unlock, MCR-178 mastery) extend, so it is designed forward-compatible from day one and lessons 4–9 + capstone slot in during M3 without reshaping it. A top-level mode switch presents Lessons alongside the existing Free-Sail sim; the lessons surface lazy-loads so Free-Sail never pays for the lesson bundle. Learner progress persists locally. This is `flow:design` because the content schema and the localStorage progress shape are hard to reverse once downstream issues bind to them — the architecture pass exists to scrutinize exactly those two surfaces.

This plan delivers the **engine + lessons 1–3 only** (the M2 slice). The Socratic tutoring loop, the graded drill runtime, mastery gating, and lessons 4–9 are explicitly out — they receive reserved schema slots and contract boundaries, not implementations.

---

## Problem Frame

First Tack's free-sail sim teaches by feel, but "the course IS the learning claim" (PRD). The lesson engine is the surface where the curriculum becomes interactive: prose + manipulable diagrams + knowledge checks + a path into the sim. The diagrams already exist (MCR-173, on `main`); the sim core exists (MCR-167); what's missing is the connective tissue — a way to author a lesson once, render it consistently, check the learner's understanding against the *same physics the boat obeys*, and remember where they are.

The hard part is not the player UI (React in known territory). It's the **content + progress contract**: get it wrong and every downstream teaching feature inherits the mistake or forces a migration. The PRD flags this directly as the open question that lands here — "Lesson authoring format … affects how Socratic trees are written." This plan resolves it and designs the schema's checkpoint, drill, and progress slots so MCR-174/172/180/178 extend rather than rewrite.

---

## Scope Boundaries

### In scope (this build)
- A typed lesson content schema (`src/lessons/schema.ts`) with a validation/normalization boundary that treats authored *structured* values as untrusted input.
- A lesson player that renders prose, diagram, checkpoint, and drill-link blocks, composing the three existing diagram components.
- A minimal inline knowledge-check with immediate feedback, validated against the sim classifier where applicable, with **stable option ids**.
- A top-level Lessons ⟷ Free-Sail mode switch, lessons lazy-loaded/code-split.
- Local (localStorage) learner-progress persistence: **namespaced by course id/version, with per-checkpoint attempt history, real version migration + raw backup, SSR/quota-safe, behind an injectable storage adapter**.
- Authored content for **lessons 1–3** (lesson 1 authored early in U1 as the schema's first consumer).
- The editorial-maritime lesson surface per DESIGN.md, browser-verified with screenshots.

### Deferred to Follow-Up Work (reserved slots only — honest, not fully designed here)
- **Socratic tutoring loop** (MCR-174): `Checkpoint.expectations` / `.misconceptions` are **reserved** (id + text only). v1 reads none of them, so MCR-174 finalizes their full shape (matching rules, hints, remediation, severity) without breaking v1. This is non-breaking precisely *because* v1 ignores them.
- **Graded drill runtime + debrief** (MCR-172): `DrillRef` carries a typed `SubSkillId`; the CTA's v1 action is plain Free-Sail sim exposure. The drill-**session handoff** (passing drill context into the sim) is explicitly deferred to MCR-172 — v1 does not pretend to launch a configured drill.
- **Progressive control unlocking** (MCR-180): `Lesson.requires?` (prerequisite lesson ids) is reserved so MCR-180 gates on an explicit dependency, not mutable display `order`. Nothing is gated in v1.
- **Mastery model / progress map** (MCR-178): reads the attempt-history records this build writes; no mastery stages computed here.
- **Lessons 4–9 + capstone** (M3 slice of MCR-175).
- **Rich-text prose AST**: prose stays `ReactNode` (see KTD-1). A bounded, inspectable rich-text AST (so a future tutor / review-card generator can read prose) is deferred — revisit at M3 if MCR-176/177 need to inspect lesson prose.
- **`?gallery` dev-flag retirement**: follow-up decision (Open Questions).

### Out of this product's identity (PRD-killed / refused)
- No SRS scheduler here (FSRS-lite is MCR-177, M3).
- No gamification chrome: no streaks, points, badges, progress-bar gamification (DESIGN.md Standing Refusals; learning-science principle 15).
- No mobile/touch (PRD-killed); desktop only.
- No re-litigation of product strategy — `prd-source`. Scope beyond the PRD → kick-back rule.

---

## Key Technical Decisions

### KTD-1 — Lesson content as typed TS/TSX modules (resolves the PRD open question)
Author lessons as typed TypeScript/TSX data modules, **not** JSON, YAML, or MDX.
- **Why not JSON/YAML:** diagrams are React components; a data-only format forces an indirection registry and loses type-checking of authored props. It also can't carry rich prose without a markup sub-language.
- **Why not MDX:** no MDX tooling in the repo; adding a Vite MDX plugin + provider is net new infrastructure the TS/TSX grain doesn't need.
- **Why TS/TSX modules win:** full type-checking of every authored value against the schema, prose as `ReactNode` (rich, type-safe), diagrams referenced by a typed descriptor (validatable, registry-mapped), zero parser.
- **This is a deliberate lock-in, not a reversible convenience.** Once checkpoint/lesson ids and progress bind to TSX-authored content, migrating to MDX/JSON is *not* trivial — accept it. `ReactNode` prose is **trusted author content**, not validated: the validation boundary covers the *structured* fields (ids, diagram descriptors, checkpoint data, refs), not opaque JSX. A bounded rich-text AST (inspectable by a future tutor/review-card generator) is deferred (Scope).
- **Constraints:** `erasableSyntaxOnly` → schema as `type`/`interface` + `const` literal unions, **never `enum`**. `verbatimModuleSyntax` → `import type`. Content `.tsx` modules export **data only** (no component export) to stay clear of `react-refresh/only-export-components`.

### KTD-2 — Diagrams referenced by typed descriptor, reset via key-remount
A lesson references a diagram by a typed descriptor, not raw JSX. `DiagramBlock` maps the descriptor to the component, **finite-guards/clamps every numeric prop** at the boundary, and resets/re-seeds via a deterministic React `key` (`${lessonId}:${blockId}:${attempt}`) — the components are uncontrolled-from-prop; the sanctioned reset path is remount (learnings doc). Lock routes through the existing `readOnly` prop (hardened for mid-drag flip, MCR-204). **Locking is wheel + trim only:** `ManeuverStepper` has *no* `readOnly` prop and is stepper-only — the diagram contract is **not** uniform. A lesson step that needs a locked maneuver either accepts the stepper as-is or U4 adds a one-line `readOnly` to `ManeuverStepper` (small, optional). **No controlled mode is built** — key-remount + readOnly covers every lesson-1–3 need.

### KTD-3 — Checkpoints validate against the sim, never hardcoded thresholds
Point-of-sail / wind-angle answer keys are computed by `pointOfSail(windRad)` from `src/sim`, never authored as degree tables (single-source-of-truth, learnings constraint 7). **Boundary subtlety:** the classifier uses `<` (not `<=`), so exactly `NO_GO_HALF_ANGLE_RAD` classifies as *close-hauled*. No-go checkpoints therefore use an angle **strictly inside** the wedge; U3 adds an explicit boundary test pinning this behavior. Vocabulary checks (terminology, tack side) carry an authored key (the sim can't classify those).

### KTD-4 — Checkpoint question model: stable ids + the kinds L1–3 need; EMT reserved
The `Checkpoint.question` is a discriminated union, **renderer switch exhaustive with a safe fallback** (an unknown future kind renders an inert "unsupported" notice, never crashes). For this build:
- `multiple-choice` — options carry **stable ids** (`{ id, label }[]`) and the answer is an `answerId`, **not an array index** (reordering options must not change saved answers or future review cards).
- `point-of-sail` — `{ windRad }`; answer derived via the sim.
- `identify` — `{ options: {id,label}[], answerId }`; the generic "name this" kind lessons 1–3 actually need for **port/starboard tack, windward/leeward, no-go identification** (which `point-of-sail` alone can't express).
- `expectations?` / `misconceptions?` (EMT) are **reserved slots, id + text only**. v1 renders none of them; **MCR-174 finalizes their full shape** (matching/hints/remediation/severity). Non-breaking precisely because v1 ignores them — softened from the prior "MCR-174 swaps the renderer" overclaim.

### KTD-5 — Progress: rich, namespaced, migration-safe, behind an injectable adapter
No localStorage precedent exists, so own it deliberately.
- **Namespaced:** store keyed `first-tack:progress:${courseId}`; the envelope carries `{ version, courseId, courseVersion, lessons }`. Bare lesson ids never collide across a future capstone / alternate path / content rewrite / reset.
- **Rich enough for MCR-178 (no later migration):** per checkpoint, an **attempt history** — `{ selectedId?, correctAtTime, correct, at }[]` — not a single pass/fail. Records what the learner chose, what was correct *at the time* (so a later content/classifier change doesn't rewrite history), and when. Mastery (MCR-178) and review-card emission (MCR-176/177) read this directly.
- **Real migration, never silent loss:** `loadProgress` runs explicit version-migration functions; an unknown/failed version is **copied to a raw backup key** (`${key}:backup:${ts}`) before falling back to default. No version bump silently wipes progress.
- **Completion is explicit:** a lesson is complete when **every checkpoint has at least one attempt with `correct === true`** — a real signal for MCR-180/178, not "answered."
- **Injectable adapter + clock:** `progressReducer` is pure; `loadProgress`/`saveProgress` take `{ storage?: StorageLike, now?: () => number }` (defaulting to `window.localStorage` + `Date.now`). This makes the whole module **node-testable without jsdom** (tests pass a `Map`-backed fake + fixed clock) and keeps it SSR/quota/serialization-safe (guard `typeof window`, try/catch → degrade to in-memory).
- **id stability is a contract:** lesson / block / checkpoint / drill / option ids are **never renamed** (like the sim's stable telemetry event names) — progress and mastery key on them. U1 documents the rule and U2 tests that progress survives lesson **reordering**.

### KTD-6 — Top-level mode switch, lessons lazy-loaded, App.tsx minimally touched
`src/app/AppShell.tsx` owns `view` state (`'free-sail' | 'lessons'`) synced to `?view=lessons` for **reload-survival** (not full deep-linking — `?view` does not encode lesson/checkpoint/return state; real lesson deep-links are a follow-up). `App.tsx` → one-line `<AppShell />`. `LessonView` is `lazy()`-imported so the lesson bundle + `diagrams.css` + **lesson fonts** code-split out of the Free-Sail/3D path (preserving MCR-205). Default view is Free-Sail. The **drill CTA enters Free-Sail as plain sim exposure** — switching views unmounts/remounts `SimCanvas` into a fresh demo sim; v1 makes no claim of a configured drill. The drill-session handoff is MCR-172's to design (DrillRef carries the `SubSkillId` it will key on).

### KTD-7 — Test posture: pure logic unit-tested, React/visual browser-verified
jsdom is not installed (MCR-194). All testable logic — schema validation, progress reducer **+ persistence (via the injected adapter)**, checkpoint scoring, mode/URL parsing — lives in pure modules with `.test.ts` coverage written **test-first**. The player, blocks, mode switch, and styling are browser-verified via the dev server + screenshots (MCR-173 posture). The one remaining automated gap — the React player↔progress wiring — stays browser-verified; adding jsdom for it is MCR-194 (deferred, not pulled into this build).

### KTD-8 — US Sailing Basic Keelboat is the canonical teaching voice
Author lessons 1–3 in **US Sailing's canonical voice**, not ASA's — a within-scope re-framing (the PRD's adopted sequence is already US Sailing's; the L1–3 delta is two labels + an emphasis shift). Concrete canonical choices:
- **"No-Go Zone"** label; prose teaches the wedge concept while the wheel + checkpoints use the sim's `NO_GO_HALF_ANGLE_RAD` (KTD-3 boundary rule applies).
- **Three-part presail check** (flotation / required equipment / crew indoctrination) as Lesson 1's safety frame.
- **Telltale literacy foregrounded** (both streaming = trimmed; windward fluttering = head up/sheet in; leeward = bear off/ease). Named in L1, activated in L2.
- **Canonical helm calls** ("Ready about → Ready → Helms a-lee"; "Prepare to jibe → Ready → Jibe-ho").
- **"jib"** (not headsail); **port/starboard tack** "named for the side the wind comes from"; **beating** for the zig-zag.
- **Residual:** the US Sailing Basic Keelboat textbook (5th ed., 2024) is paywalled; grounding is the public competency standard + editorial + school reproductions. Item-level textbook fidelity is a follow-up — sufficient for L1–3 fundamentals.

---

## High-Level Technical Design

### Component & data-flow architecture

```mermaid
graph TD
    App[App.tsx] --> Shell[AppShell.tsx<br/>view state + ?view sync]
    Shell -->|view = free-sail default| Sim[SimCanvas.tsx<br/>existing, on main]
    Shell -->|view = lessons, lazy| LV[LessonView.tsx<br/>table of contents]
    LV --> LP[LessonPlayer.tsx<br/>renders blocks + nav]
    LP --> Blocks{block.kind}
    Blocks -->|prose| PB[ProseBlock]
    Blocks -->|diagram| DB[DiagramBlock<br/>key-remount + finite-guard]
    Blocks -->|checkpoint| CB[CheckpointBlock<br/>stable-id options + verdict]
    Blocks -->|drill| DL[DrillLinkBlock<br/>CTA → Free-Sail exposure]
    DB --> Diag[src/diagrams/*]
    CB --> Score[checkpoint.ts]
    Score --> SimCore[src/sim · pointOfSail]
    Content[content/lesson-01..03.tsx] -.authored data.-> Validate[validate.ts]
    Validate -.validated COURSE.-> LV
    LP <-->|reducer + adapter| Progress[progress.ts<br/>namespaced · attempt history · migration]
    DL -.sets view.-> Shell
```

### Content + progress schema shape (directional — final field names settled in U1)

```text
Course      = { id: CourseId, version: number, lessons: Lesson[] }
Lesson      = { id, order, title, subtitle?, objectives: string[],
                blocks: LessonBlock[], requires?: LessonId[] }   // requires reserved → MCR-180
LessonBlock = ProseBlock | DiagramBlock | CheckpointBlock | DrillBlock   // discriminated on `kind`
  ProseBlock      = { kind:'prose', id, body: ReactNode, margin?: ReactNode }  // trusted author content
  DiagramBlock    = { kind:'diagram', id, diagram: DiagramRef, caption?: ReactNode }
  CheckpointBlock = { kind:'checkpoint', id, checkpoint: Checkpoint }
  DrillBlock      = { kind:'drill', id, drill: DrillRef }
DiagramRef  = { type:'points-of-sail', initialWindRad?, readOnly? }
            | { type:'trim', windAngleRad?, initialTrim?, readOnly? }
            | { type:'maneuver', maneuver:'tack'|'jibe', initialFrame? }   // no readOnly (stepper-only)
Checkpoint  = { id, prompt: ReactNode,
                question:
                  | { kind:'multiple-choice', options: {id,label:ReactNode}[], answerId }  // stable id, not index
                  | { kind:'point-of-sail', windRad: number }                             // answer via sim
                  | { kind:'identify', options: {id,label:ReactNode}[], answerId },        // tack side / windward-leeward / no-go
                expectations?: Expectation[],     // reserved (id+text); MCR-174 finalizes — v1 reads none
                misconceptions?: Misconception[] }
DrillRef    = { id, subSkill: SubSkillId, label: ReactNode }   // SubSkillId = literal union; MCR-172 finalizes set
Progress    = { version: 1, courseId, courseVersion,
                lessons: Record<LessonId, {
                  status, completedAt?, lastVisitedAt,
                  checkpoints: Record<CheckpointId, {
                    attempts: { selectedId?, correctAtTime, correct, at }[] }> }> }
// storage key: `first-tack:progress:${courseId}` ; complete = every checkpoint has an attempt with correct===true
```

### Forward-compatibility contract (why this is flow:design)

| Schema slot | This build renders | Downstream issue extends it by |
|---|---|---|
| `Checkpoint.expectations` / `.misconceptions` | ignored (reserved, id+text) | MCR-174 finalizes EMT shape + swaps the checkpoint renderer; non-breaking (v1 reads none) |
| `DrillRef.subSkill` (typed union) | CTA → plain Free-Sail exposure | MCR-172 finalizes the `SubSkillId` set + builds the scored drill + session handoff keyed on it |
| `Progress` attempt history (per checkpoint) | recorded, no gating | MCR-178 mastery + MCR-176/177 review cards read attempts directly — no migration |
| `Lesson.requires?` (reserved) | unused (free navigation) | MCR-180 gates unlock on prerequisites, not mutable `order` |
| `Course` namespace + version migration | namespaced, migration-ready | future capstone / alt path / content rewrite slot in without collision or data loss |

---

## Requirements

| ID | Requirement | Trace |
|---|---|---|
| R1 | Lessons authored as typed TS/TSX modules behind a validated, normalized schema (structured fields validated; prose trusted) | PRD open question; KTD-1 |
| R2 | Schema forward-compatible with MCR-174/172/180/178 via reserved, typed slots (EMT, SubSkillId, requires, attempt-history, namespace) | PRD M2/M3 staging; forward-compat table |
| R3 | Player composes the diagram components via key-remount + readOnly (wheel/trim only) + finite-guarded props | learnings constraints 1–4; KTD-2 |
| R4 | Inline knowledge-check with immediate feedback; **stable option ids**; point-of-sail/identify answers derived from the sim where applicable, never hardcoded; no-go uses an angle strictly inside the wedge | learnings constraint 7; KTD-3/4 |
| R5 | Drill-launch CTA = honest Free-Sail exposure; `SubSkillId` typed; graded runtime + session handoff deferred to MCR-172 | PRD drill staging; KTD-6 |
| R6 | Top-level Lessons ⟷ Free-Sail switch; lessons + fonts lazy-loaded/code-split; App.tsx one-line | learnings constraint 6; MCR-205; KTD-6 |
| R7 | Progress: namespaced, attempt-history, real migration + raw backup, completion = all-checkpoints-correct, injectable adapter, SSR/quota-safe; free navigation, recommended order; no gamification | PRD usability; DESIGN.md refusals; KTD-5 |
| R8 | Lessons 1–3 authored to a real teaching bar in US Sailing's canonical voice; lesson 1 authored early in U1 | research/01-curriculum.md §5; US Sailing standard; KTD-8 |
| R9 | Lesson surface honors DESIGN.md editorial-maritime grammar and palette tokens | DESIGN.md Surfaces/Typography/Color |

---

## Output Structure

```text
src/lessons/
  schema.ts                      # types only (Course, Lesson, LessonBlock union, Checkpoint, DiagramRef, DrillRef, SubSkillId, Progress)
  validate.ts                    # pure: validate/normalize authored content; finite-guard diagram props; id-uniqueness + monotonic order
  progress.ts                    # pure reducer + namespaced, migration-safe, adapter-injected localStorage helpers
  checkpoint.ts                  # pure: score a checkpoint answer (stable ids); point-of-sail/identify delegate to src/sim where applicable
  modeParam.ts                   # pure: parse/serialize the ?view URL param
  LessonView.tsx                 # lessons surface: table of contents + mounts the player
  LessonPlayer.tsx               # renders one lesson's blocks + prev/next + free nav, wires progress
  blocks/
    ProseBlock.tsx
    DiagramBlock.tsx             # descriptor → component; key-remount; finite-guard; imports diagrams.css
    CheckpointBlock.tsx          # immediate-feedback check (stable-id options) + verdict stamp; exhaustive+fallback kind switch
    DrillLinkBlock.tsx           # CTA → Free-Sail exposure (slot for MCR-172)
  content/
    index.ts                     # COURSE: validated ordered Lesson[] (+ courseId/version)
    lesson-01-boat-and-language.tsx   # authored in U1 (vertical slice — schema's first consumer)
    lesson-02-where-is-the-wind.tsx
    lesson-03-points-of-sail.tsx
  lessons.css                    # sailcloth page, Fraunces/Literata, marginalia, verdict stamp; @font-face / font <link> loaded HERE (lazy), not global
  __tests__/
    validate.test.ts
    progress.test.ts
    checkpoint.test.ts
    modeParam.test.ts
src/app/
  AppShell.tsx                   # NEW: view state + ?view sync; free-sail | lessons
src/App.tsx                      # MODIFY: one-line → <AppShell />
src/main.tsx                     # MODIFY (minimal): keep ?gallery dev flag; no behavior change to default render
```

---

## Implementation Units

> Test-first applies to U1–U3 and U6's parser (pure logic, failing `.test.ts` first). U4, U5, U7, U8 are React/visual (no jsdom) — browser-verified via the dev server with screenshots (KTD-7). Dependency order: U1 → (U2, U3) → U4 → U5 → U6 → U7 → U8.

### U1. Content schema + validation boundary + lesson 1 (vertical slice)
**Goal:** the typed contract every downstream issue binds to, a normalization layer that makes authored typos degrade safely, and a **real lesson 1 as the schema's first consumer** so a wrong contract surfaces now, not at U7.
**Requirements:** R1, R2, R3 (prop guards), R8 (lesson 1).
**Dependencies:** none.
**Files:** `src/lessons/schema.ts`, `src/lessons/validate.ts`, `src/lessons/content/lesson-01-boat-and-language.tsx`, `src/lessons/__tests__/validate.test.ts`.
**Approach:** define `Course`, `Lesson` (with `requires?`), the `LessonBlock` union, `Checkpoint` (3 question kinds + reserved EMT id+text), `DiagramRef` (maneuver has no `readOnly`), `DrillRef` with `SubSkillId` (literal union seeded from the PRD launch set + L1–3 needs, marked MCR-172-finalized), and `Progress` — all as `type`/`interface` + literal unions (no `enum`). `validate.ts`: `validateCourse`/`validateLesson` (unique lesson/block/checkpoint/option ids, monotonic `order`, required fields, `answerId` ∈ option ids) + `normalizeDiagramRef` (clamp/finite-guard numeric props; NaN → safe default; `initialFrame` clamped like `ManeuverStepper`). **Document the id-stability rule** (never rename ids) in `schema.ts`. Author **lesson 1** (terminology, US Sailing voice) as typed data to pressure-test the schema; render comes in U4/U5.
**Patterns to follow:** pure-helper discipline of `src/sim/frameAdapter.ts`, `src/diagrams/geometry.ts`; `import type`.
**Execution note:** write `validate.test.ts` failing first.
**Test scenarios:**
- Valid course (incl. real lesson 1) passes; ids/order intact.
- Duplicate block id / duplicate checkpoint id / duplicate option id → error naming the id.
- Duplicate lesson id / non-monotonic `order` → error.
- `multiple-choice`/`identify` with `answerId` not in option ids → error.
- `normalizeDiagramRef`: `initialTrim` 1.5→1, −0.2→0; `initialWindRad` NaN→finite default; out-of-range `initialFrame`→`[0,len-1]`.
- Reserved `expectations`/`misconceptions` (id+text) carried through untouched.
- `LessonBlock.kind` and `question.kind` exhaustiveness (compile-level + a fallback test).
**Verification:** `npm test` green; `tsc -b` clean; lesson 1 validates as real content.

### U2. Progress model + persistence (rich, namespaced, migration-safe)
**Goal:** remember the learner in a shape MCR-178 reads with no migration, never losing data on a bad write or a version bump.
**Requirements:** R7, R2.
**Dependencies:** U1.
**Files:** `src/lessons/progress.ts`, `src/lessons/__tests__/progress.test.ts`.
**Approach:** pure `progressReducer(state, action)` — `visitLesson`, `recordAttempt` (pushes `{selectedId?, correctAtTime, correct, at}`), `completeLesson` (derived: all checkpoints have a `correct===true` attempt). Envelope `{ version:1, courseId, courseVersion, lessons }`, key `first-tack:progress:${courseId}`. `loadProgress({storage?, now?})`/`saveProgress(...)`: SSR-guard `typeof window`, try/catch around adapter + JSON (degrade to in-memory), run explicit version-migration functions, copy unknown/failed payloads to `${key}:backup:${ts}` before defaulting. Adapter + clock injected (default `window.localStorage` + `Date.now`).
**Patterns to follow:** pure reducer + thin injectable IO seam; versioned envelope.
**Execution note:** write `progress.test.ts` failing first (using a `Map`-backed fake storage + fixed clock).
**Test scenarios:**
- `recordAttempt` ×N then `completeLesson` → lesson complete only when every checkpoint has a `correct===true` attempt; attempt order/timestamps preserved; input not mutated.
- Unknown action → unchanged state.
- `loadProgress`: absent key → default; corrupt JSON → default + backup written, no throw; stale `version` → migration runs (or backup + default), no throw.
- `saveProgress` when adapter `setItem` throws (quota) → no throw, degraded signal.
- `typeof window === 'undefined'` (no adapter) → default, no adapter access.
- **id-stability/reorder:** progress saved under lesson order [1,2,3] loads correctly after lessons are reordered to [2,1,3] (keyed by id, not position).
**Verification:** `npm test` green; reducer pure; no module-top-level `localStorage` access; backup-on-mismatch asserted.

### U3. Checkpoint scoring (single source of truth, stable ids)
**Goal:** grade an answer correctly, consistently with the boat, on stable ids.
**Requirements:** R4, KTD-3.
**Dependencies:** U1.
**Files:** `src/lessons/checkpoint.ts`, `src/lessons/__tests__/checkpoint.test.ts`.
**Approach:** `scoreCheckpoint(question, answer)` → `{ correct, correctAnswer }`. `multiple-choice`/`identify` compare `answerId` (stable id). `point-of-sail` derives the correct label via `pointOfSail(windRad)` from `src/sim`. Pure; no DOM.
**Patterns to follow:** sim barrel import; `src/diagrams/__tests__` angle conventions.
**Execution note:** write `checkpoint.test.ts` failing first.
**Test scenarios:**
- `point-of-sail` at beam-reach scores beam-reach correct, close-hauled incorrect; `correctAnswer === pointOfSail(angle)` (derivation, not duplication).
- **No-go boundary:** an angle strictly inside the wedge (e.g. `NO_GO_HALF_ANGLE_RAD * 0.5`) scores `no-go`; exactly `NO_GO_HALF_ANGLE_RAD` scores `close-hauled` (pins the `<` boundary; prevents authoring a "no-go" question at the boundary).
- `multiple-choice`/`identify` by `answerId`; reordering options does **not** change the result (stable-id guard).
- A guard test asserting the point-of-sail value comes from `pointOfSail`, not a literal.
**Verification:** `npm test` green; grep confirms no point-of-sail degree literals in `checkpoint.ts` or content.

### U4. Lesson blocks + diagram embedding
**Goal:** the four block renderers, hardened against authored input, on stable-id checkpoints.
**Requirements:** R3, R4, R5, R9 (block styling).
**Dependencies:** U1, U3.
**Files:** `src/lessons/blocks/ProseBlock.tsx`, `DiagramBlock.tsx`, `CheckpointBlock.tsx`, `DrillLinkBlock.tsx`, `src/lessons/lessons.css` (block styles). *Optional:* add `readOnly?` to `src/diagrams/ManeuverStepper.tsx` only if a lesson step needs a locked maneuver.
**Approach:** `DiagramBlock` maps a normalized `DiagramRef` → component, deterministic `key` reset (KTD-2), lock via `readOnly` (wheel/trim only), and **imports `diagrams.css`**. `CheckpointBlock` renders `prompt` + answer affordance keyed on **option ids** (radio for multiple-choice/identify; for `point-of-sail`, choice chips beside a read-only `PointsOfSailWheel` showing the angle), `kind` switch **exhaustive with an inert fallback** for unknown kinds; on submit calls `scoreCheckpoint`, shows a verdict stamp (Port/Starboard, 80ms settle, no bounce), records via a `recordAttempt` callback. `DrillLinkBlock` renders a Buoy-Orange CTA calling `onLaunchDrill`. `ProseBlock` renders Literata body + optional marginalia. Do not intercept pointer events over the diagram SVG.
**Patterns to follow:** `src/diagrams/DiagramGallery.tsx` embedding; `diagrams.css` tokens (no inline hex); DESIGN.md verdict-stamp + one-orange rule.
**Test scenarios (browser-verified — no jsdom):** wheel/trim render and drag inside a lesson; `readOnly` locks without an overlay; an unknown `question.kind` renders the inert notice (not a crash); wrong answer → Port verdict, right → Starboard; CTA fires `onLaunchDrill`; out-of-range authored diagram prop renders safely. `Test expectation: logic covered in U1/U3; blocks verified via dev-server harness + screenshots.`
**Verification:** dev server renders all four block types; screenshot shows diagram + verdict; console clean; diagram chunk still code-split in `dist/`.

### U5. Lesson player shell + navigation
**Goal:** render a full lesson, move between lessons, wire progress with explicit completion.
**Requirements:** R6 (player half), R7 (free nav + completion), R2.
**Dependencies:** U1, U2, U4.
**Files:** `src/lessons/LessonPlayer.tsx`, `src/lessons/LessonView.tsx`, `src/lessons/lessons.css` (page/nav styles).
**Approach:** `LessonView` = pilot-book table of contents (recommended order, free navigation to any lesson, completion ticks) + mounted `LessonPlayer`. `LessonPlayer` maps `lesson.blocks` to renderers, threads the progress reducer (visit on mount, `recordAttempt` on checkpoint, lesson marked complete only when every checkpoint has a correct attempt), prev/next + back-to-contents. Reads the validated `COURSE`. No gating; `order` is presentation only; `requires` unused.
**Patterns to follow:** plain hooks (`useReducer` for progress — first in the app, justified by the state machine); `useId` for a11y as `Hud.tsx`.
**Test scenarios (browser-verified):** contents → lesson → next → prev preserves attempt state; refresh mid-lesson restores from localStorage; a lesson shows complete only after all checkpoints are answered correctly; free-nav to a later lesson works with no unlock ceremony.
**Verification:** dev server full lesson-1 walk-through; reload restores; contents reflects correct-completion; no gamification chrome.

### U6. Top-level mode switch (Lessons ⟷ Free-Sail)
**Goal:** present Lessons alongside the sim without Free-Sail paying for the lesson bundle or fonts.
**Requirements:** R6.
**Dependencies:** U5.
**Files:** `src/app/AppShell.tsx` (new), `src/App.tsx` (modify → `<AppShell />`), `src/lessons/modeParam.ts` + `src/lessons/__tests__/modeParam.test.ts`, minimal `src/main.tsx` touch only if needed.
**Approach:** `AppShell` owns `view` synced to `?view=lessons` (parse on load, `pushState` on switch, `popstate` listener) for reload-survival (not deep-linking). `LessonView` is `lazy()` + `Suspense`, so it, `diagrams.css`, `lessons.css`, **and the lesson fonts** code-split out of Free-Sail. Default `view = 'free-sail'`. A chart-ink affordance enters Lessons; the drill CTA switches `view` back to Free-Sail (plain exposure, no drill handoff). `modeParam.ts` is the pure, tested parser/serializer.
**Patterns to follow:** `src/main.tsx` lazy + `Suspense fallback={null}` + `URLSearchParams`; keep `App.tsx` a one-liner.
**Execution note:** write `modeParam.test.ts` failing first.
**Test scenarios:** `modeParam` parses `?view=lessons`→`'lessons'`, absent/garbage→`'free-sail'`, round-trips on serialize (headless). Browser-verified: toggling enters Lessons + updates URL; reload with `?view=lessons` lands in Lessons; back returns to Free-Sail; **the lesson chunk AND fonts are absent from the initial Free-Sail network load**.
**Verification:** `npm test` green for `modeParam`; network panel confirms lessons + fonts are lazy; `App.tsx` diff is one line.

### U7. Authored content — lessons 2–3 + course assembly
**Goal:** the remaining real lessons + a validated, namespaced course (lesson 1 already authored in U1).
**Requirements:** R8, R4, R2.
**Dependencies:** U1–U5.
**Files:** `src/lessons/content/lesson-02-where-is-the-wind.tsx`, `lesson-03-points-of-sail.tsx`, `src/lessons/content/index.ts` (`COURSE` with `courseId`/`version`).
**Approach:** author lessons 2–3 as typed data, US Sailing voice (KTD-8), worked-example-first, each ending in a knowledge check; point-of-sail/identify answers sim-derived; no-go questions strictly inside the wedge.
- **Lesson 2 — Where Is the Wind?:** finding wind (ripples, shroud telltales, masthead fly, feel), true vs apparent ("apparent = the wind you feel"), downwind-feels-calm; telltale literacy. Diagram: interactive `PointsOfSailWheel`. Checkpoints: `point-of-sail` + an `identify` (windward/leeward).
- **Lesson 3 — Points of Sail & the No-Go Zone:** the points of sail; **port/starboard tack** (`identify`, authored key — "named for the side the wind comes from"); in irons + beating; forward-reference the "Ready about / Helms a-lee" call. Diagrams: `PointsOfSailWheel` + `TrimDiagram`. Checkpoints: `point-of-sail` at several angles (no-go strictly inside) + tack-side `identify`.
**Patterns to follow:** `src/diagrams/maneuvers.ts` authored-data style; tutor marginalia as Literata-italic `margin` ReactNode (not a live tutor — MCR-174).
**Test scenarios:** `content.test.ts` asserts the shipped `COURSE` passes `validateCourse`, every `point-of-sail`/`identify` answer is finite/resolvable, and no no-go question sits at the boundary. Teaching quality browser-verified.
**Verification:** `npm test` includes course-validates; dev-server walk-through of all three lessons; every checkpoint scores correctly.

### U8. Editorial-maritime styling pass + visual verification
**Goal:** the lessons surface reads like a pilot book per DESIGN.md, verified by screenshot.
**Requirements:** R9.
**Dependencies:** U4–U7.
**Files:** `src/lessons/lessons.css` (finalize, **including @font-face / font `<link>` so fonts ship with the lazy lesson chunk, never global `index.html`/`index.css`**).
**Approach:** sailcloth page, Tar ink, Fraunces titles (SOFT 0/WONK 0), Literata 68ch left-anchored + ~220px marginalia gutter, B612 labels, verdict stamp (Port/Starboard, 2° off-axis, 80ms settle), Buoy-Orange single accent, 2px radius, hairline rules. Load Fraunces/Literata/B612/B612 Mono **from the lazy lesson surface**. Reconcile lesson palette tokens with `src/diagrams/diagrams.css` tokens (extend, don't duplicate divergent hex). Honor Standing Refusals; scope lesson CSS so it can't leak into `.pos-wheel`/`.diagram`/`.stepper-svg`.
**Patterns to follow:** `diagrams.css` token + class-scoping; DESIGN.md Typography/Color/Motion; `docs/design/preview-cats-paw.html` reference.
**Test scenarios:** `Test expectation: none — pure styling; verified visually.` Browser-verified: lesson page matches DESIGN.md grammar at 1080px; verdict stamp animates per spec; fonts load **only** in the lessons view; resize legibility holds; diagram styles unaffected.
**Verification:** screenshots of all three lessons + a checkpoint verdict, checked against DESIGN.md; Free-Sail network load shows no lesson fonts; lint + `tsc -b` clean.

---

## Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Schema churns once MCR-174/172 build against it | Low (post-review) | High | Reserved typed slots (EMT id+text, `SubSkillId`, `requires`); EMT non-breaking because v1 reads none; vertical-slice lesson 1 pressure-tests the schema in U1. |
| Progress shape forces a mastery migration | Low (post-review) | Med | Attempt history + namespace + `correctAtTime` recorded now (KTD-5); MCR-178 reads without migration. |
| A version bump silently wipes progress | Low | Med | Explicit migration functions + raw backup key before default (KTD-5); reorder-survival + backup tests. |
| Diagram embedding regresses MCR-204 hardening | Low | Med | Lock via `readOnly`, reset via `key`, no player gestures over the SVG; browser-verify drag in a lesson. ManeuverStepper non-uniformity called out (KTD-2). |
| Lesson bundle/fonts leak into Free-Sail (undoes MCR-205) | Low | Med | `lazy()` LessonView; fonts in `lessons.css`; network-panel assertion (U6/U8). |
| No jsdom → React player wiring untested in CI | Known | Low–Med | Logic + persistence fully node-tested via the injected adapter; only the React wiring is browser-verified; jsdom = MCR-194 (deferred). |
| Drill CTA → fresh demo sim feels like a dead end | Low | Low | Honest framing: plain sim exposure; `DrillRef.subSkill` carries what MCR-172 will key the real handoff on. |
| No-go checkpoint authored at the `<` boundary | Low | Low | KTD-3 rule + U3 boundary test + U7 "strictly inside" content check. |

---

## Open Questions (non-blocking)

- **Retire `?gallery`?** Lean: keep as dev-only for now; revisit at M3.
- **Lesson deep-linking** (encode lesson/checkpoint in the URL) — deferred; `?view` only survives reload. File as a follow-up if sharing a specific lesson becomes wanted.
- **Marginalia on narrow widths:** the ~220px gutter folds under below ~900px (desktop-only, low priority).
- **US Sailing textbook fidelity (residual):** lessons 1–3 grounded on the public standard + editorial; the 5th-ed. textbook is paywalled. Item-level fidelity for lessons 4–9 may warrant acquiring it — Linear follow-up, not blocking.
- **Rich-text prose AST** — deferred; revisit at M3 if review-card/tutor generation must inspect prose (KTD-1).

---

## System-Wide Impact

- **First cross-view state** (`AppShell.view`), **first `useReducer`** (progress), **first `localStorage`** — all previously absent. Contained to `src/app/AppShell.tsx` and `src/lessons/`.
- **`App.tsx`** changes to `<AppShell />` (one line); sim/render/diagrams/sim untouched.
- **Bundle:** adds a lazy lessons chunk (incl. fonts); Free-Sail entry unchanged in size (verified).
- **Downstream unblocks:** MCR-174, MCR-172, MCR-180, MCR-178 bind to the schema + progress shape this delivers.

---

## Sources & Research

- **PRD:** `~/Documents/Work/30_Projects/First-Tack/docs/strategy/2026-06-12-first-tack-v1-prd.md` — lessons-engine §198, milestones §230, open questions §247.
- **Curriculum:** `research/01-curriculum.md` — 9-lesson outline §5, misconceptions §3, sequencing §2 (US Sailing's sample syllabus).
- **Learning science:** `research/03-learning-science.md` — AutoTutor EMT (the reserved `Checkpoint` slots), worked-examples-first, immediate declarative feedback, "score diagnostically, not decoratively."
- **US Sailing canonical voice (KTD-8, web research 2026-06-14):** [US Sailing Basic Keelboat standard](https://www.ussailing.org/education/adult/certification-courses-endorsements/basic-keelboat/), [telltale/trim editorial](https://www.ussailing.org/news/jib-and-mainsail-trim-how-telltales-work/), [ASA points-of-sail](https://americansailing.com/articles/points-of-sail/) + school reproductions; textbook (5th ed., 2024) paywalled.
- **Design:** `~/Documents/Work/30_Projects/First-Tack/DESIGN.md`; `docs/design/preview-cats-paw.html`.
- **Institutional learnings:** `docs/solutions/2026-06-14-lesson-diagram-patterns.md` — key-remount reset, `readOnly` lock, pointer-id model, clamp-at-boundary, single-source-of-truth, preserve code-split, no jsdom.
- **Repo grounding:** React 19.2 / TS 6.0 / Vite 8 / Vitest 4 (node env, no jsdom); no router/MDX/state-lib/localStorage; `erasableSyntaxOnly` + `verbatimModuleSyntax`; `src/diagrams/*` prop contracts (ManeuverStepper has no `readOnly`); `src/main.tsx` `?gallery` lazy split (MCR-205); `src/sim` `pointOfSail` + `NO_GO_HALF_ANGLE_RAD` (`<` boundary) + stable telemetry event names.
- **Architecture review (2026-06-14):** `/plan-eng-review` + Codex outside-voice — see `## GSTACK REVIEW REPORT` below.

---

## Implementation Tasks

All review findings were folded **into** the implementation units above (U1–U8), not deferred — so there are no separate build tasks beyond the units. Mapping for traceability:

- **Rich/namespaced progress + migration + backup + completion criteria + adapter injection** → U2, KTD-5.
- **Stable checkpoint option ids + `identify` kind + exhaustive/fallback renderer** → U1, U3, U4, KTD-4.
- **`SubSkillId` typed union + `Lesson.requires?` + EMT reserved (id+text)** → U1, KTD-4/Scope.
- **id-stability contract + reorder-survival test** → U1 (doc) + U2 (test), KTD-5.
- **No-go `<` boundary rule + test** → U3, KTD-3.
- **Fonts ship with the lazy lesson chunk** → U6/U8, KTD-6.
- **Vertical-slice lesson 1 in U1** → U1.
- **Honesty fixes** (ManeuverStepper no `readOnly`; `?view` ≠ deep-link; drill CTA = plain exposure; MDX lock-in; ReactNode = trusted) → KTD-1/2/6.

Open follow-ups (already in Open Questions, file to Linear at wrap, none blocking): lesson deep-linking, `?gallery` retirement, US Sailing textbook fidelity, rich-text prose AST.

---

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | strategy ran via Caspian PRD (`prd-source`) |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | clean | 22 findings (6 EM-pass + 16 outside-voice), all folded into U1–U8; 0 unresolved, 0 critical gaps |
| Outside Voice | Codex (`gpt-5.5`, high effort) | Independent 2nd opinion | 1 | issues_found→folded | 18 findings; strongest catches: thin progress shape, index-based MC answers, order-as-gating, drill-CTA dead-end, font/lazy contradiction, node-test adapter |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | — | DESIGN.md grammar encoded in U4/U8; optional |

- **CROSS-MODEL:** strong agreement on the localStorage migration gap, id-stability, `DrillRef.subSkill` typing, and adapter-based testability. No unresolved cross-model tension — all four decision forks resolved with the user (rich+namespaced progress · stable ids + needed kinds · reserve deferred slots honestly · vertical-slice lesson 1), and every clear-cut correction folded.
- **VERDICT:** ENG CLEARED — architecture hardened, ready to implement. The two hard-to-reverse surfaces (content schema, progress store) were the review focus and are now forward-compatible with MCR-174/172/180/178 by construction.

NO UNRESOLVED DECISIONS

---

## Outcome

**Shipped** (2026-06-14) — [PR #7](https://github.com/zmcray/first-tack/pull/7), MCR-175 → In Review.

All 8 implementation units delivered as specified, with the architecture-review decisions and the `/ce-code-review` fixes folded in:
- U1 schema + validation + lesson 1 (vertical slice) · U2 progress (attempt history, migration, injectable adapter) · U3 checkpoint scoring (sim-derived) · U4 blocks · U5 player + free nav · U6 lazy mode switch · U7 lessons 2–3 · U8 editorial-maritime styling.
- **187 unit tests** (pure logic, test-first), `tsc`/`eslint` clean, production build clean, browser-verified end to end. Code-split preserved.

**Deviations from plan:** point-of-sail checkpoints render band chips only (the labelled wheel would give away the answer — the teaching wheel is a separate block); the progress reducer's completion view stays decoupled from the content `Course` (renamed `CompletionCourse`, not merged) rather than coupling the reducer to the full schema.

**Residuals:** [MCR-239](https://linear.app/mcraygroup/issue/MCR-239) (cross-tab write safety, Med), [MCR-240](https://linear.app/mcraygroup/issue/MCR-240) (hardening group, Low). Learnings captured in `docs/solutions/2026-06-14-lessons-engine-patterns.md`. Lessons 4–9 + capstone remain the M3 slice of MCR-175.
