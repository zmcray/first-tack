# First Tack — Project Status

**Current status:** **M2 — drill system (MCR-172) shipped to PR #9, In Review.** A per-fixed-step (60 Hz) `onStep` sim seam → pure latched evaluator (hold-band + oriented swept-gate after a controlled-maneuver window) → 3 drills + build-time validation → isolated additive result store → SimCanvas-mirroring runner + task-gap-action debrief → `?view=drills` catalog + id-first lesson router. 310 tests; hold drill sail-verified, gate engine unit-tested. M1 + M2 lessons engine (MCR-173/175) are on `main`; Socratic tutor (MCR-174, PR #8) and drills (MCR-172, PR #9) are both in review awaiting human merge. Next: merge #8/#9, then MCR-176 (telemetry feed) / MCR-178 (mastery) bind to the drill-result shape.

Linear project: **First Tack** (Mcraygroup / MCR). Plans live in `docs/plans/`.

## Build Log

| Date | Event | Plan | Issue |
|---|---|---|---|
| 2026-06-14 | Build session started | `docs/plans/archive/plan-2026-06-14-wind-visualization-layer.md` | MCR-169 |
| 2026-06-14 | Build session started | `docs/plans/archive/plan-2026-06-14-boat-controls.md` | MCR-170 |
| 2026-06-14 | Build session started | `docs/plans/archive/plan-2026-06-14-free-sail-mode.md` | MCR-171 |
| 2026-06-14 | Lessons engine + lessons 1–3 — 10 commits, 187 tests, browser-verified. PR #7. Residuals: MCR-239, MCR-240 | `docs/plans/archive/plan-2026-06-14-lessons-engine.md` | MCR-175 |
| 2026-06-14 | M1 + M2 lessons engine merged to `main` (PRs #2/#3/#4/#7) | — | MCR-169/170/171/175 |
| 2026-06-15 | Build session started (flow:design; plan + eng review ENG CLEARED, 11 findings incl. 3 blockers folded) | `docs/plans/plan-2026-06-15-drill-system.md` | MCR-172 |
| 2026-06-15 | Drill system shipped — 10 commits, 310 tests, hold drill sail-verified + gate engine unit-tested. PR #9 (In Review). Review: 10 personas + Codex, 8 fixes applied. Learnings: `docs/solutions/2026-06-15-drill-system-patterns.md`. Residuals: MCR-246 + comments on MCR-243/239/178 | `docs/plans/archive/plan-2026-06-15-drill-system.md` | MCR-172 |
