---
date: 2026-06-14
type: architecture
issue: MCR-175
module: src/lessons/
tags: [react, localStorage, forward-compat-contract, code-split, no-jsdom]
---

# Lessons engine — patterns & pitfalls (MCR-175)

Compound learnings from building the lesson engine (schema + player + lessons 1–3).
Read before touching `src/lessons/` or building MCR-174/172/180/178 against the schema.

## What worked

- **Vertical-slice the schema's first consumer early.** Authoring real lesson 1 *inside* U1 (not waiting for U7) pressure-tested the content schema at design time and surfaced shape problems before the player was built on top of it. The architecture-review call to do this paid off.
- **Architecture pass + an independent model before any code.** `/plan-eng-review` + Codex on the *plan* caught the hard-to-reverse schema/persistence landmines (thin progress shape, no `courseVersion` check, index-based answers, order-as-gating) while they were cheap to fix. The later `/ce-code-review` then caught the *implementation* edges. Two different gates, two different bug classes.
- **Injectable IO seam beats jsdom.** `loadProgress`/`saveProgress` take `{ storage?, now? }` (default `window.localStorage` + `Date.now`). The whole persistence layer is node-testable with a `Map`-backed fake — no jsdom, fully deterministic. This is the pattern for any browser-IO module in this repo (jsdom is deliberately absent; see MCR-194).
- **Single source of truth via derivation.** Checkpoint point-of-sail answers are computed by the sim's `pointOfSail()`, never an authored degree table. Content can't drift from the boat. A guard test asserts the value comes from the classifier, not a literal.

## Pitfalls the plan missed (caught in review — don't repeat)

- **A React `key` on a single non-array child is INERT.** Keys only reconcile siblings in an array. `<div>{<Foo key={k}/>}</div>` will NOT remount `Foo` when `k` changes — React matches by position. The key-remount reset seam must live on the element keyed *among siblings*, i.e. parent-controlled: `LessonPlayer` keys `<DiagramBlock key={lessonId:blockId}/>`. To force a re-seed, change that parent key (append an attempt counter).
- **localStorage load needs structural + namespace validation, not a version sniff.** Checking only `version === N` lets a corrupt-but-versioned payload (`{version:1}` with no `lessons`) reach and crash consumers, and makes a documented `COURSE_VERSION` "bump to reset" lever silently do nothing. Validate `courseId` + `courseVersion` + that `lessons` is an object; back up + reset on any mismatch (same safety net as a version bump).
- **Derived completion timestamps drift if recomputed.** `completeLesson` fired on every checkpoint submit and recomputed `completedAt` forward each time. Freeze it: `if (status === 'complete') return state`. Anything downstream reads (MCR-178) should be stable once set.
- **`react-hooks/purity` flags `Date.now()` in render-defined event handlers.** Route wall-clock reads through a tiny `now()` seam module (`src/lessons/clock.ts`). Same idea as the injectable clock; keeps the lint rule happy and centralizes the one impurity.
- **Validate the numbers that COMPUTE a graded answer.** `normalizeDiagramRef` finite-guarded diagram props, but the point-of-sail `windRad` (which derives the correct answer) was unchecked — a NaN silently scores `'run'`. The validation boundary must cover every authored number that feeds a classifier, not just render props.
- **Don't trust the Vite preview console buffer for "is it clean now?"** It accumulates stale HMR "Failed to reload" errors from mid-edit transient syntax errors across reloads. The authoritative current-state check is a clean `npm run build` (+ tsc) plus a live render, not the buffered console.

## New patterns established (reusable)

- **Forward-compat-by-reservation.** Slots for unbuilt downstream features (EMT tutor fields, `SubSkillId`, `Lesson.requires`) are typed and reserved but read by nothing in v1 — so the owning issue (MCR-174/172/180) can finalize their shape *without breaking v1*. Reserve honestly (id + text), don't over-design the unbuilt contract.
- **Lazy mode-switch preserving a code-split.** `AppShell` lazy-imports the heavy surface (`LessonView`) so its JS + CSS + fonts split out of the default entry; verify in `dist/` + the network panel, and load fonts from the lazy CSS (never global `index.css`). `startTransition` on the view change keeps the current screen up while the chunk loads instead of flashing a blank Suspense fallback.
- **Stable ids over array indices in persisted/answer data.** Multiple-choice answers key on a stable option `id`, never the array position — so reordering options never invalidates saved answers or future review cards. Same rule for any id that persistence or a downstream consumer binds to.
