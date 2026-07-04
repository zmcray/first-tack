# First Tack — Project Status

**Current status:** **M2 — drill system (MCR-172) + Socratic tutor (MCR-174) merged to `main`.** M1 + M2 lessons engine (MCR-173/175) also on `main`. MCR-172: a per-fixed-step (60 Hz) physics-graded drill evaluator (hold-band + oriented swept-gate after a controlled-maneuver window) + 3 drills + isolated result store + `?view=drills` catalog + id-first lesson router (PR #9). MCR-174: an async, LLM-pluggable `TutorStrategy` driving a pump→hint→prompt→tell ladder with misconception remediation over all 9 lesson 1–3 checkpoints (PR #8). **M3 started: MCR-176 (closed-loop producer — sim telemetry → tutor/SRS feed) shipped to PR #11 (merged).** The `src/review/` module turns checkpoint failures, drill gaps, and sustained sim mistakes (pinching/luff) into deduplicated review-card candidates + a live in-sim coaching prompt; the scheduler (MCR-177), mastery (MCR-178), and LLM tutor (MCR-181) bind to the shipped candidate contract. Next M3: MCR-177 (FSRS-lite) / MCR-178 (mastery).

Linear project: **First Tack** (Mcraygroup / MCR). Plans live in `docs/plans/`.

## Build Log

| Date | Event | Plan | Issue |
|---|---|---|---|
| 2026-06-14 | Build session started | `docs/plans/archive/plan-2026-06-14-wind-visualization-layer.md` | MCR-169 |
| 2026-06-14 | Build session started | `docs/plans/archive/plan-2026-06-14-boat-controls.md` | MCR-170 |
| 2026-06-14 | Build session started | `docs/plans/archive/plan-2026-06-14-free-sail-mode.md` | MCR-171 |
| 2026-06-14 | Lessons engine + lessons 1–3 — 10 commits, 187 tests, browser-verified. PR #7. Residuals: MCR-239, MCR-240 | `docs/plans/archive/plan-2026-06-14-lessons-engine.md` | MCR-175 |
| 2026-06-14 | M1 + M2 lessons engine merged to `main` (PRs #2/#3/#4/#7) | — | MCR-169/170/171/175 |
| 2026-06-15 | Build session started (flow:design; plan + eng review ENG CLEARED, 9 findings folded) | `docs/plans/archive/plan-2026-06-15-socratic-tutor-engine.md` | MCR-174 |
| 2026-06-15 | Socratic tutor engine shipped — 8 commits, 307 tests, browser-verified, PR #8. 10-persona+Codex review (no P0/P1). Residuals: MCR-243 + comments on MCR-181/178. Plan archived. | `docs/plans/archive/plan-2026-06-15-socratic-tutor-engine.md` | MCR-174 |
| 2026-06-15 | Build session started (flow:design; plan + eng review ENG CLEARED, 11 findings incl. 3 blockers folded) | `docs/plans/archive/plan-2026-06-15-drill-system.md` | MCR-172 |
| 2026-06-15 | Drill system shipped — 10 commits, 310 tests, hold drill sail-verified + gate engine unit-tested. PR #9. Review: 10 personas + Codex, 8 fixes applied. Learnings: `docs/solutions/2026-06-15-drill-system-patterns.md`. Residuals: MCR-246 + comments on MCR-243/239/178 | `docs/plans/archive/plan-2026-06-15-drill-system.md` | MCR-172 |
| 2026-06-15 | MCR-172 + MCR-174 merged to `main` (PRs #8/#9); completed MCR-170/171 plans archived (PR #10) | — | MCR-172/174 |
| 2026-06-16 | Build session started (flow:design; plan + eng review ENG CLEARED — ce-plan council + plan-eng-review + Codex, 7 findings folded; baseline 355 tests green) | `docs/plans/plan-2026-06-16-sim-telemetry-tutor-srs-feed.md` | MCR-176 |
| 2026-06-16 | Closed-loop producer shipped — 6 commits, 34 new tests (389 total), closed loop verified live via checkpoint source (sim sources unit-tested; rAF paused in headless preview). PR #11 merged. Learnings: `docs/solutions/2026-06-16-review-feed-patterns.md`. Residual: MCR-250. Plan archived. | `docs/plans/archive/plan-2026-06-16-sim-telemetry-tutor-srs-feed.md` | MCR-176 |
| 2026-06-24 | Build session started (flow:ship; baseline 421 tests green + production build green) | — | MCR-246 |
| 2026-06-24 | Gate drill tuning shipped — tack gate moved onto sailed trajectory, tack criteria v2, jibe gate verified, 423 tests + build + lint green. PR #18. | — | MCR-246 |
| 2026-06-27 | Free-sail HUD/sail-fill fix shipped — sail visual state now follows sim luffing truth, powered downwind regression covered, HUD bottom zones hardened. PR #21 green; Linear sync blocked by expired token. | `docs/plans/archive/plan-2026-06-27-free-sail-hud-sail-fill.md` | MCR-234 |
| 2026-06-27 | Lesson DOM wiring coverage shipped — added per-file jsdom coverage for opening a lesson, answering a checkpoint, and persisting progress through the real React surface. Linear sync blocked by expired token. | `docs/plans/archive/plan-2026-06-27-mcr-194-lesson-dom-wiring-test.md` | MCR-194 |
| 2026-06-27 | Lesson deep links shipped — `?view=lessons&lesson=<id>` now reloads and browser-navigates to the selected lesson without pulling lesson content into the default bundle. Linear sync blocked by expired token. | `docs/plans/archive/plan-2026-06-27-mcr-240-lesson-deep-links.md` | MCR-240 |
| 2026-06-27 | Free-sail HUD/sail-fill fix shipped — sail visual state now follows sim luffing truth, powered downwind regression covered, HUD bottom zones hardened. PR #21 green; Linear sync blocked by expired token. | `docs/plans/archive/plan-2026-06-27-free-sail-hud-sail-fill.md` | MCR-234 |
=======
| 2026-06-27 | Point-of-sail band labels deduped — diagrams and checkpoint chips now share one label source with fallback-safe lookup. Linear sync blocked by expired token. | — | MCR-243 |
>>>>>>> origin/main
