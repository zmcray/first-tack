# First Tack — Project Status

**Current status:** **M3 — closed-loop review system in progress.** MCR-176 (closed-loop producer — sim telemetry → tutor/SRS feed) is merged; the `src/review/` module turns checkpoint failures, drill gaps, and sustained sim mistakes (pinching/luff) into deduplicated review-card candidates + a live in-sim coaching prompt. MCR-177 (FSRS-lite scheduler) shipped to PR #19, adding a scheduler/queue layer over those candidates. MCR-178 (mastery) and MCR-181 (LLM tutor) bind to the shipped candidate/scheduler contracts later.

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
| 2026-06-27 | Build session started (flow:standard; merge-on-write plan; baseline 423 tests + build green) | `docs/plans/archive/plan-2026-06-27-lessons-progress-cross-tab-write-safety.md` | MCR-239 |
| 2026-06-27 | Cross-tab write safety shipped — lessons progress merges per-checkpoint attempts by timestamp; drill results merge by attemptId and cap after merge. 429 tests + build + lint green; PR #20; learnings: `docs/solutions/2026-06-27-cross-tab-localstorage-merge-pattern.md`. Residuals: none. | `docs/plans/archive/plan-2026-06-27-lessons-progress-cross-tab-write-safety.md` | MCR-239 |
| 2026-06-27 | Lesson DOM wiring coverage shipped — added per-file jsdom coverage for opening a lesson, answering a checkpoint, and persisting progress through the real React surface. Linear sync blocked by expired token. | `docs/plans/archive/plan-2026-06-27-mcr-194-lesson-dom-wiring-test.md` | MCR-194 |
| 2026-06-27 | Lesson deep links shipped — `?view=lessons&lesson=<id>` now reloads and browser-navigates to the selected lesson without pulling lesson content into the default bundle. Linear sync blocked by expired token. | `docs/plans/archive/plan-2026-06-27-mcr-240-lesson-deep-links.md` | MCR-240 |
| 2026-06-27 | Point-of-sail band labels deduped — diagrams and checkpoint chips now share one label source with fallback-safe lookup. Linear sync blocked by expired token. | — | MCR-243 |
| 2026-06-27 | Progressive control unlocking shipped — preserved lesson prerequisites and added lesson-completion control gates: Lesson 1 unlocks tiller, Lesson 2 main sheet, Lesson 3 jib sheet; HUD shows locked/unlocked controls. Supersedes lesson-only fallback PR #27. | `docs/plans/archive/plan-2026-06-27-mcr-180-progressive-control-unlocking.md` | MCR-180 |
| 2026-06-27 | Build session started (flow:design; plan + CEO/eng review cleared; baseline 423 tests + build green) | `docs/plans/archive/plan-2026-06-27-spaced-repetition-fsrs-lite.md` | MCR-177 |
| 2026-06-27 | FSRS-lite scheduler shipped — isolated `first-tack:srs:*` store, due/new queue, genre derivation, soft lapses, rating summaries. 435 tests + build + lint green; PR #19; learnings: `docs/solutions/2026-06-27-srs-scheduler-patterns.md`. Residuals: none. | `docs/plans/archive/plan-2026-06-27-spaced-repetition-fsrs-lite.md` | MCR-177 |
| 2026-06-27 | Mastery model / progress map shipped — derived mastery stages over lessons, drills, and review cards; Lessons progress map; drill catalog/direct-launch gating from lesson 3 completion. Supersedes the earlier read-model-only fallback. | `docs/plans/archive/plan-2026-06-27-mcr-178-mastery-progress-map.md` | MCR-178 |
| 2026-06-27 | Live Claude tutor shipped — preserved JSON-safe tutor context + abort/timeout controls, added `/api/tutor` serverless Anthropic adapter, client `TutorStrategy`, env-gated activation, and scripted fallback. Supersedes prereq-only PR #26. | `docs/plans/archive/plan-2026-06-27-mcr-181-live-llm-tutor.md` | MCR-181 |
