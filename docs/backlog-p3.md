# P3 backlog — codebase review 2026-07-01

Deferred P3 (polish) findings from the full health audit in
[docs/plans/2026-07-01-001-codebase-review.md](plans/2026-07-01-001-codebase-review.md)
(finding numbers below refer to that report — full sites/standard/evidence there).
Every item was verified against the actual code before inclusion. P1s and P2s were
filed to Linear (MCR-462 … MCR-511); these stay here until promoted.

> **⚠️ One unfiled P2:** *F34 — reconcile diagrams.css* (self-declared pre-merge shim:
> off-Tar ink `#16222e`, `--coral` token, pure-white strokes, system font, pill buttons;
> `src/diagrams/diagrams.css:2,11,14,16,43,72,135`, `ManeuverStepper.tsx:41`). Linear's
> free-tier issue limit blocked creation — **file this to Linear when the workspace has
> headroom.** Fix: tokens → Tar / Buoy Orange / Sailcloth, B612 labels with italic wind
> text (cartography rule), 2px stepper buttons.

## Structure & placement

- [ ] **F7 — Split proceduralSloop.ts (709 lines, two jobs).** Materials factory + lofting library tangled with the one-off boat assembly (`src/render/boat/proceduralSloop.ts:57,186,451`). Cut along existing seams into `boat/materials.ts` + `boat/loft.ts`, leaving pure assembly (~260 lines). The MCR-185 GLTF swap needs the materials/loft halves either way.
- [ ] **F8 — Deduplicate the PointOfSail guard + ValidationError.** Exhaustive `isPointOfSail` and `ValidationError` duplicated verbatim (`lessons/validate.ts:58`, `drills/validate.ts:18`). Move the guard into `sim/telemetry.ts` beside the type; hoist one shared `ValidationError`. Deletes ~15 lines.
- [ ] **F12 — Collapse the duplicate course-id constants.** `DRILLS_COURSE_ID` (`drills/content.ts:12`) and `COURSE_ID` (`lessons/content/index.ts:17`) are both `'first-tack-v1'`, kept equal only by a comment; DrillRunner imports **both** and uses a different one for results (l.188) vs the review feed (l.120). One constant in a tiny shared module — same module the entry-chunk fix (MCR-490) needs, so do them together.
- [ ] **F13 — Move modeParam.ts to src/app/.** App-level view routing (`View = 'free-sail' | 'lessons' | 'drills'`) lives in `src/lessons/` with one consumer (`AppShell.tsx:2`). Move file + test before the MCR-177 Review view adds a fourth `View`.
- [ ] **F44 — Move the keyboard/controls layer out of render/.** `src/render/controls.ts` is DOM-free feel logic; onboarding/ imports render/ for a non-rendering concern (`onboarding/steps.ts:1`, `Onboarding.tsx:2`). Move to `src/input/` (or `src/app/`), passing ControlRates in from RENDER_PARAMS at the call site.
- [ ] **F45 — Move seedSimulator out of render/.** `src/render/seedSimulator.ts` is a pure sim scenario (sole import `'../sim'`; body is `createSimulator({...}) + stepN(480)`); its test is a physics test living in `render/__tests__`. Move to `src/app/` (or expose as a sim scenario helper); move the test with it.
- [ ] **F46 — Point deep sim imports at the barrel.** Five sites import `FIXED_DT`/`SimFrame` from `sim/integrator` directly while also importing from `'../sim'` in the same file (`SimCanvas.tsx:4`, `drills/evaluator.ts:3`, `DrillRunner.tsx:5`, 2 tests). Switch to the barrel; optionally add a `no-restricted-imports` rule for `src/sim/*` to hold the seam.

## State & data integrity

- [ ] **F20 — Add a tutor timeout.** `CheckpointBlock.tsx:33` claims the panel "never hangs" on timeout, but `:183` is a bare `await tutor.next(...)` (catch handles rejection only) and `checkpointSession.ts:66` makes `awaitingTutor` a permanent dead-end for a hung promise. Invisible with today's instant scripted tutor; bites the moment MCR-181's fetch-backed strategy stalls. Fix: `Promise.race([tutor.next(ctx), rejectAfter(TUTOR_TIMEOUT_MS)])` reusing the existing `tutorMoveFailed` path; document settle-or-be-cut-off on the interface.
- [ ] **F21 — Consume (or delete) the `{ok}` quota signal.** Every `save*`/`record*` returns `{ok}` as the designed quota-failure signal; zero call sites read it (`LessonView.tsx:47`, `DrillRunner.tsx:189`, `SimCanvas.tsx:98`). On QuotaExceededError, hours of progress silently don't persist. Minimally a one-time `console.warn` per store; ideally one hairline "progress isn't saving" notice; otherwise delete the return values — an unread signal implies handling that doesn't exist.
- [ ] **F22 — Bound the corruption backups.** `backup()` writes full store copies under never-reused timestamped keys (`progress.ts:232`, `store.ts:143`, `results.ts:81`); nothing reads, prunes, or restores them, and the `removeItem` all three `StorageLike` interfaces demand is never called anywhere. Keep one backup per store under a fixed `${key}:backup` key (or prune on write). Fold into the `createPersistedStore` helper (MCR-467).

## Performance

- [ ] **F17 — Stop rebuilding the GPU scene on drill retry / free-sail relaunch.** `beginAttempt()` ends in `rebuild()` (`DrillRunner.tsx:241` — including the *first* Start click, double-building the mount-time scene at l.206) and `relaunch()` reuses it (`SimCanvas.tsx:210`); each pays new WebGLRenderer + shader compiles + PMREM sky bake + 256² water-normal synthesis + sloop build (~50–150 ms hitch) when only the sim seed and camera pose change. Keep `rebuild()` for `webglcontextrestored` only; give CameraRig a `reseed(pos, yaw)`. (MCR-167 one-owner-per-concern.)
- [ ] **F18 — Vendor chunk for three/react.** `vite.config.ts` has no build config; the 801 kB entry is cache-busted on every app-code change and the 500 kB warning fires permanently, masking real regressions. Do alongside MCR-490 (entry-chunk un-leak).
- [ ] **F19 — Handle DPR changes without a resize event.** `setPixelRatio` lives only in `resize()` (`scene.ts:122`); dragging the window between 1x/2x monitors leaves the hero scene blurry or over-rendering 4× fill (zero `matchMedia` anywhere in src). A re-arming `matchMedia('(resolution: …dppx)')` change listener calling the existing `handles.resize(...)` — fold into the shared sim-surface shell (MCR-471).

## Test quality

- [ ] **F24 — Exercise the audio-coach dedupe-window expiry.** The harness clock is frozen (`audioCoach.test.ts:28` — `nowMs: () => 1000`), so `now - lastAt` is always 0 and the re-allow branch of the 4500 ms window has zero coverage; a flipped comparison or stuck `lastAt` passes green. Mutable clock + one test: speak → true, t+4499 → false, t+4501 → true (pins `duplicateWindowMs`).

## Design compliance (DESIGN.md)

Most of these shrink or vanish once the Cat's Paw re-skin (MCR-500/502) lands — re-check before working them standalone.

- [ ] **F35 — Drill chrome off-palette.** Desaturated stamp colors (`drills.css:129` `#5fd39a`, `:132` `#ff8a6a`) instead of bright Port Red/Starboard Green (the verdict language the telltales teach); a second blue toggle accent (`:61`), cool grays (`:146`, `:206`), ad-hoc amber (`:30`); lesson verdict stamps use the AA *prose* hexes where the spec says bright *stamp* hexes (`lessons.css:333`). Map to the named palette; toggles' on-state → Buoy Orange.
- [ ] **F36 — Wind annotation colors off-canon.** Steel-blue true-wind arrow + coral apparent-wind arrow (`renderParams.ts:248-249`) and a single coral telltale (`:182`) instead of red/green yarns. Telltales → Port/Starboard by side; arrows per the two-species spec (barbed chart arrow vs masthead pennant). Rendered-world water/sky colors are exempt; these are annotation ink.
- [ ] **F37 — Delete the mobile media queries.** ~50 lines of dead 780px/620px accommodation in a desktop-only product (`index.css:503`, `:513`) that hide Relaunch and the wind toggles below 620px. Delete the 620px block; keep only the `max-height: 680px` short-window clause.
- [ ] **F38 — Converge border-radius to the 2px canon.** 19 declarations off-spec: 999px pills, 8–10px cards, 0.65rem bubble (`index.css:270`, `:327`; `onboarding.css:28`; `coach-nudge.css:12`; `drills.css:86`; `diagrams.css:135`). Largely subsumed by the re-skin; add a grep gate so it can't regress.
- [ ] **F39 — Replace the favicon.** `public/favicon.svg` is an off-brand purple/blue blurred bolt (palette + blur + brand violations in the most-seen pixel). Chart-ink mark on Sailcloth (letterspaced FT or a Tar barbed wind arrow), palette hexes only.
- [ ] **F40a — Pin Fraunces SOFT/WONK in drills.css.** All three Fraunces uses omit the mandatory `font-variation-settings: 'SOFT' 0, 'WONK' 0` (`drills.css:91`, `:117`, `:176`); lessons.css pins all four of its uses. This exact failure shipped once before (Decisions Log 2026-06-12). Add the pin or a shared utility class.
- [ ] **F40b — One orange at a time in checkpoints.** Selected choice ring + Check button are Buoy Orange simultaneously (`lessons.css:286` + `CheckpointBlock.tsx:271-276`). Restyle the selected state in Tar ink (not Teak — Teak is banned on buttons); keep orange solely on the enabled Check button.

## Dead code (grep-verified, pure deletions)

- [ ] **F41 — Delete six dead RENDER_PARAMS.palette keys** (`renderParams.ts:147-162`), including the superseded gelcoat-hull trio whose authoritative-sounding tuning prose describes a boat that no longer exists. Point `windViz.particles.color` at the palette so `spindrift` lives once.
- [ ] **F42 — Delete the unused `Course` interface in drills/schema.ts** (`:95`) — zero users, name-collides with the real lessons `Course`; an autocomplete trap in a file MCR-178 will read as contract.
- [ ] **F43 — Delete `knotsToMs`** (`sim/vec.ts:35`) — defined, star-re-exported through the barrel, never called (its twin `msToKnots` has 5 real uses).
