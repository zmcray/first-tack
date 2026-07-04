---
Created: 2026-07-01
Tier: n/a (health audit, report-only)
Linear Project: First Tack
Linear Issue: none (findings to be filed individually on deferral)
Task: Full codebase health review — structure, consistency, performance, state integrity, test quality, DESIGN.md compliance
---

# First Tack codebase review — 2026-07-01

**Scope:** everything under `src/` (app, sim, render, drills, lessons, review, onboarding, diagrams), `index.html`, `public/`, and the vite/tsconfig/eslint configs (~15.7k lines).
**Contracts audited against:** `AGENTS.md` (workflow/standards), `docs/solutions/*.md` (architecture patterns), `DESIGN.md` (Cat's Paw UI contract, `~/Documents/Work/30_Projects/First-Tack/DESIGN.md`).
**Method:** nine parallel review passes (structure/duplication, dead code, module boundaries, consistency, hot-loop perf, Three.js/bundle perf, state & data integrity, test quality, UI standards), then adversarial verification of every finding against the actual code — each finding was re-derived from the cited files/greps before inclusion; nothing plausible-but-unconfirmed survived. 57 raw findings deduped to 40 (9 were cross-dimension duplicates of the same root cause). 33 findings were verified by an independent adversarial pass; 15 were re-derived manually after their verifier agents failed on a session limit (marked ✋ below); every finding in this report was confirmed against real code either way. Zero findings were refuted outright.

**Severity:** P1 correctness/data-loss · P2 performance/structure · P3 polish.

---

## Clean bill (verified, no findings)

Worth recording so future audits don't re-litigate:

- **`sim/` purity is perfect** — zero hits for react/three/DOM/localStorage/rAF across all of `src/sim`. `render/` never imports from lessons/drills/review/onboarding.
- **Accumulator/timestep discipline** — `sim.tick` clamps wall dt (`MAX_TICK_SECONDS = 0.25`), rejects non-finite dt; `loop.ts` mirrors the clamp, single accumulator owner (MCR-167 honored). No spiral of death.
- **Three.js disposal** — `scene.ts dispose()` is genuinely complete (traversed geometries/materials, shader uniform textures, PMREM, envTarget, renderer); `windViz.dispose()` ordering is correct.
- **No secrets** — zero `import.meta.env` / key / token material reaches the bundle; no `.env*` files exist.
- **TypeScript hygiene in code** — zero `any` / `as any` / `@ts-ignore` escapes in production code (but see F10: the compiler isn't actually enforcing this).
- **Sim physics test suite is exemplary** — `determinism.test.ts` proves bit-identical replay; `curriculum.test.ts` derives no-go/VMG/polar truths emergently through the public seam with a P-D helmsman, not magic numbers.
- **Vector/angle math is centralized** — all conversions go through `sim/vec.ts`; the few raw `Math.atan2` sites are domain-appropriate one-offs.
- **Store envelope guards** — all three JSON stores wrap `getItem` and `JSON.parse` in try/catch, version-gate, and back up before discarding (but see F2: guards are one level deep).
- `lessons.css` core grammar is the reference Cat's Paw implementation (Literata 17/1.62/68ch, pinned Fraunces, B612 labels, 2px radii, hairline rules, orange-carries-Tar).

---

## P1 — correctness / data loss

### F1. Audio coach floods the speech queue during hold-band drills (shipped feature unusable)
**Severity:** P1 · **Sites:** [DrillRunner.tsx:249](src/drills/DrillRunner.tsx#L249) (`pushHud` feeds `speak(line)` on the 120 ms HUD interval), [DrillRunner.tsx:41](src/drills/DrillRunner.tsx#L41), [audioCoach.ts:42](src/drills/audioCoach.ts#L42) (exact-text dedup), [DrillRunner.tsx:191](src/drills/DrillRunner.tsx#L191)
**Standard:** correctness of the just-shipped MCR-184 feature; bounded-growth-on-periodic-paths principle (the same one telemetry's ring and `RESULTS_PER_DRILL` follow).
**Why it matters:** hold-band drills are the exact case the coach was built for. While holding the band, the HUD line becomes a ticking counter (`0.1 / 10s holding close-hauled`, `0.2 / …`) — every tick is textually distinct, so `createAudioCoach`'s exact-text dedup never fires and `speechSynthesis.speak()` enqueues ~8 utterances/second. The backlog grows without bound; the spoken coach lags reality by minutes and the verdict is drowned. **This is on the current unmerged branch (`zack/mcr-184-audio-coach`) — fix before merge.**
**Fix:** speak state-transition cues, not the ticking counter: compute a coarse cue key (band name + status, no `holdS`) in `pushHud`, and/or make the coach latest-wins (`synth.cancel()` before each `speak`), and have `finish()` call `stop()` before the forced verdict so the outcome is heard immediately. Pair with the F22 test so the cue *stream* is what's under test.

### F2. Store shape-guards are one level deep — a valid-JSON wrong-inner-shape payload crashes the reducers, and in free sail kills the rAF loop ✋
**Severity:** P1 · **Sites:** [progress.ts:218](src/lessons/progress.ts#L218) (`isWellFormedProgress` stops at `lessons` is-object), [progress.ts:132](src/lessons/progress.ts#L132) (`lesson.checkpoints[id]` throws when a persisted record lacks `checkpoints`), [progress.ts:157](src/lessons/progress.ts#L157) (`cp.attempts.filter` on non-array), [store.ts:135](src/review/store.ts#L135)/[store.ts:107](src/review/store.ts#L107) (`prev.incidents.some` on a card missing `incidents`), [results.ts:73](src/drills/results.ts#L73)/[results.ts:53](src/drills/results.ts#L53) (`prev.some` on a non-array drill entry), [feed.ts:28](src/review/feed.ts#L28) (`apply()` promises "never throws" but doesn't guard the reducer), [loop.ts:61](src/render/loop.ts#L61) (rAF reschedule is the frame's last line)
**Standard:** the stores' own documented contract (progress.ts:211-217 claims the guard "stops a corrupt-but-versioned object from … crashing … the reducer / player"; feed.ts:9-10 claims "never throws … never breaks sailing"); MCR-176 review-candidate contract validation-at-the-seam.
**Why it matters:** the guards validate the envelope, then `return parsed as T` — inner records are trusted blindly. A payload like `{version:1, courseId, cards:{"sim:pinching":{}}}` passes `loadReviewCards`, then the first recorded mistake throws `TypeError` inside `reviewStoreReducer`. Blast radius: (a) there is **no ErrorBoundary anywhere in src** (grep confirmed), so a progress-reducer throw white-screens Lessons; (b) worse, `recordSimMistake` is called from `onStep` inside `sim.tick` inside `frame()` — the throw propagates before `requestAnimationFrame(frame)` re-arms, so **one corrupt localStorage record permanently freezes the whole sim**. Reproduced empirically with a 4-case vitest probe (all four reducers crash on payloads their loaders accepted).
**Fix:** converge on one canonical deep-validation pattern (fits naturally inside the F3 shared store helper): extend each `isWellFormed` to validate per-record shape and *drop individually malformed records* rather than nuking the store; wrap `feed.apply`'s load→reduce→save in try/catch returning `{ok:false}` so the "never throws" contract holds at the seam MCR-177/178 bind to. Add the four probe payloads as regression tests.

---

## P2 — structure & duplication

### F3. The versioned-localStorage store machinery is copied near-verbatim across four modules — and the copies have drifted
**Severity:** P2 · **Verified (adversarial).** Merges three cross-dimension duplicates.
**Sites:** [progress.ts:245](src/lessons/progress.ts#L245) (the original: `StorageLike` l.34, `resolveStorage` l.54, `backup` l.230, `migrate` seam l.201, load ladder l.245-291, save l.297), [results.ts:92](src/drills/results.ts#L92) (line-for-line copy — **but dropped the `migrate` seam entirely**, and folds the version test inside `isWellFormed`), [store.ts:165](src/review/store.ts#L165) (third copy), [onboarding/storage.ts:26](src/onboarding/storage.ts#L26) (fourth `StorageLike`/`resolveStorage`, narrower shape)
**Standard:** DRY; `docs/solutions/2026-06-16-review-feed-patterns.md` "Mirror the proven store lineage" — the lineage is propagated by copy-paste; the "isolated additive store" rule (drill-system-patterns.md) requires isolated *keys + versions*, not four copies of the IO mechanics.
**Why it matters:** ~90 duplicated lines per store, already drifted: `results.ts` has no `migrate` function anywhere, so a future `DRILLS_VERSION` bump silently discards where its siblings offer migration. MCR-177 (scheduler) and MCR-178 (mastery) each need a new persisted store and will copy this a fifth and sixth time; every hardening fix must then land N times.
**Fix:** extract one generic helper — `src/app/persistedStore.ts`: `createPersistedStore<T>({key, version, empty(), isWellFormed(parsed), migrate?}, env?)` → `{load(): T, save(t): {ok}}` — owning the shared `StorageLike`/`Env` types, `resolveStorage`, parse guard, version gate, backup-before-discard, never-throw save. Each module keeps its own key, version constant, envelope check, and pure reducer (isolation doctrine intact). Net deletion ≈ 200 lines; one canonical place to land the F2 deep-validation fix and for MCR-177/178 to bind to.

### F4. SimCanvas and DrillRunner duplicate the entire ~150-line imperative sim-surface shell — and the copies have already drifted
**Severity:** P2 · **Verified (adversarial, adjusted).** Merges three duplicates (structure + boundary + consistency passes independently found it).
**Sites:** [SimCanvas.tsx:215](src/app/SimCanvas.tsx#L215)-309 (onResize / onContextLost / onContextRestored + pointer orbit + wheel + key handlers + 11 addEventListener / 11 removeEventListener pairs; `poseNow` l.164, `rebuild` l.185, constants l.23-26), [DrillRunner.tsx:254](src/drills/DrillRunner.tsx#L254)-332 (the same block copied; `poseNow` l.201 byte-identical, `rebuild` l.213 adds gate markers, identical `HUD_INTERVAL_MS`/`ORBIT_SENS` l.29-30), [DrillRunner.tsx:289](src/drills/DrillRunner.tsx#L289) (drift proof: `onKeyDown` lacks SimCanvas.tsx:267's `if (e.code in KEY_BINDINGS) e.preventDefault()` — latent today because html/body are overflow:hidden, but the defensive guard was silently dropped in the copy)
**Standard:** DRY / single owner for hardened lifecycle code — StrictMode double-mount, WebGL context-loss rebuild, pointercancel drag release, blur key-flush, alive-flag async guards are safety-critical boilerplate that must not fork. SimCanvas is the designated sim↔Three composing adapter; DrillRunner forking it is also a boundary breach.
**Why it matters:** this shell encodes every hard-won lifecycle lesson in the repo. Two copies means every future fix lands twice or drifts (proven: MCR-255 was fixed in both, the preventDefault guard was lost in one). A third sim surface — the obvious MCR-177 review scenario player — forks it again.
**Fix:** extract `src/render/simSurface.ts` (or a `useSimSurface` hook): takes the canvas and `getSim()`/`getControls()` accessors (both surfaces rebind `let sim`/`let controls` on relaunch/retry, so late binding is required) plus options (`decorate?(scene)` for gate markers with matching dispose, `onKeyDown?` extras, `onRebuild?`). It owns createScene/createLoop, poseNow, rebuild, and all pointer/wheel/key/blur/resize wiring — including the `KEY_BINDINGS` preventDefault, so drills get it too. Deletes ~150 lines from each component.

### F5. Coaching-nudge presentation plumbing duplicated in both shells instead of living in review/
**Severity:** P2 · **Verified (adversarial).** Companion to F4 (extract together or separately).
**Sites:** [SimCanvas.tsx:97](src/app/SimCanvas.tsx#L97)-116, [DrillRunner.tsx:124](src/drills/DrillRunner.tsx#L124)-140
**Standard:** app/ composes; presentation-throttle logic for review nudges belongs in the review module's own engine (`review/coach.ts` already owns `nudgeThrottleReducer` and `NUDGE_SHOW_S`).
**Why it matters:** the MCR-255 wall-clock-vs-sim-time cooldown bug had to be fixed twice — both sites carry the same explanatory comment, proof the duplication already cost a double-fix. MCR-181 makes `nudgeForMistake` genuinely async; retry/timeout/cancellation policy would have to be written twice again.
**Fix:** add `createNudgePresenter({now, show, hide})` to `src/review/coach.ts` encapsulating throttle state, the async resolve, the auto-hide timer, and a `dispose()` both effects call in cleanup. Each component shrinks to `presenter.offer(mistake)`.

### F6. drills/markers.ts builds Three.js meshes inside the drills module, duplicating render/buoys.ts geometry
**Severity:** P2 · **Verified (adversarial).**
**Sites:** [markers.ts:11](src/drills/markers.ts#L11), [markers.ts:28](src/drills/markers.ts#L28) vs [buoys.ts:45](src/render/buoys.ts#L45)
**Standard:** layering contract — `render/` renders the world; feature modules own domain logic, not scene construction.
**Why it matters:** mark geometry (float radius/height, topmark, materials, waterline offset) is copy-pasted with *slightly different numbers* (0.5 vs 0.55 radius, 1.3 vs 1.4 height) — a visual retune of buoys silently misses drill gates. Also drags drills/ into a Three dependency it doesn't otherwise need.
**Fix:** move gate-marker construction to `src/render/` (extend buoys.ts with an exported `makeMark(color)` used by both, or `src/render/gateMarkers.ts`) taking the sim-world `Gate` as input; drills/ keeps only the pure type. Deletes the duplicated float+topmark code.

### F7. proceduralSloop.ts (709 lines) tangles a reusable geometry/material library with the one-off boat assembly
**Severity:** P3 · **Verified (adversarial).**
**Sites:** [proceduralSloop.ts:57](src/render/boat/proceduralSloop.ts#L57) (material factories), [:186](src/render/boat/proceduralSloop.ts#L186) (lofting library), [:451](src/render/boat/proceduralSloop.ts#L451) (assembly)
**Standard:** one-file-one-job; the `rigContract.ts` seam already isolates the MCR-185 GLTF swap — the file behind it should be similarly separable.
**Why it matters:** MCR-185 replaces the *assembly* with a GLTF model, but the material factories (envMapIntensity-tuned to the baked sky) and sail-camber lofting are exactly what the import will still need; entangled, the swap either deletes useful math or drags 450 dead lines along.
**Fix:** cut along the existing internal seams into `boat/materials.ts` and `boat/loft.ts`, leaving `proceduralSloop.ts` as pure assembly (~260 lines). No behavior change; `BoatRig`/`validateRig` untouched.

### F8. The exhaustive PointOfSail guard and ValidationError type are duplicated verbatim between the two validators
**Severity:** P3 · **Verified (adversarial).** Merges a consistency-pass duplicate.
**Sites:** [lessons/validate.ts:58](src/lessons/validate.ts#L58), [drills/validate.ts:18](src/drills/validate.ts#L18)
**Standard:** sim/ owns the PointOfSail vocabulary (`telemetry.ts`); a runtime guard for a sim type belongs beside the type.
**Fix:** move `isPointOfSail` (with its `Record<PointOfSail, true>` exhaustiveness trick) into sim/telemetry.ts and re-export from the barrel; hoist one shared `ValidationError`. Pure deletion of ~15 lines.

---

## P2 — consistency & configs

### F9. The sim barrel re-exports ~20 internals no external code consumes
**Severity:** P2 · **Verified (adversarial, adjusted).**
**Sites:** [sim/index.ts:10](src/sim/index.ts#L10)-19 (wind block), [:20](src/sim/index.ts#L20)-28 (entire foil block), [:29](src/sim/index.ts#L29)-37 (entire forces block), [:38](src/sim/index.ts#L38)-49 (integrator + params + telemetry internals)
**Standard:** the barrel's own "one public seam" intent (`sim/README.md` documents the API as `createSimulator`; MCR-167 one-owner-per-concern); dead-export principle. Verifier independently grepped all code outside `src/sim` — zero external consumers for every name in the foil/forces blocks and most of wind/telemetry.
**Why it matters:** MCR-177/178/181 bind next; a barrel advertising foil coefficients and force integrators as public API invites coupling to physics internals that were never meant to leave sim/. Trimming makes the real contract legible.
**Fix:** delete the foil and forces re-export blocks and the unused wind names (keep the internal import of `vmgUpwind`); trim integrator exports to `initialState, FIXED_DT, type SimFrame` (drop `step`/`computeFrame`; update `sim/README.md:47` which documents `step()` as public); drop `DEFAULT_PARAMS`; trim the telemetry block to `pointOfSail`, `NO_GO_HALF_ANGLE_RAD`, and the event types actually consumed.

### F10. TypeScript `strict` is not enabled anywhere — yet the codebase already passes `tsc --strict` ✋
**Severity:** P2 · **Sites:** [tsconfig.app.json:2](tsconfig.app.json#L2) (no `strict`/`strictNullChecks`/`noImplicitAny`), [tsconfig.node.json](tsconfig.node.json), [eslint.config.js:14](eslint.config.js#L14) (non-type-checked recommended config doesn't backfill)
**Standard:** TS strictness convention + the project fact that sim/drill/store correctness "must be trustworthy via unit tests alone" — un-strict null checking is exactly the bug class tests won't reliably catch.
**Why it matters:** the code is manifestly written strict-style (every store narrows `unknown`, guards `string | null`), but the compiler enforces none of it — the discipline lives in author habit. A forgotten null-guard in MCR-177/178 work compiles clean. **Re-verified: `npx tsc -p tsconfig.app.json --strict --noEmit` exits 0 today** — the flag is free.
**Fix:** add `"strict": true` to both tsconfigs. Optionally move eslint to `tseslint.configs.strict`.

### F11. Lesson content is validated fail-fast at module load; drill content only inside a unit test ✋
**Severity:** P2 · **Sites:** [lessons/content/index.ts:20](src/lessons/content/index.ts#L20) (`assertValidCourse` throws at load in dev/test/prod), [drills/content.ts:30](src/drills/content.ts#L30) (`DRILLS` exported raw), [drills/validate.ts:82](src/drills/validate.ts#L82) (no `assertValidDrills` exists), [drills/__tests__/content.test.ts:51](src/drills/__tests__/content.test.ts#L51) (the only enforcement)
**Standard:** drills/validate.ts's own header ("the analog of lessons/validate.ts … fail the build instead"); drill-system-patterns.md validation boundary. Grep-confirmed: `validateDrills` has zero non-test callers.
**Why it matters:** the drill content header explicitly invites live tuning ("TUNABLE numbers … tuned live while sailing"); an edit that skips `npm test` can ship a coincident gate or missing gapText that silently misgrades. Lessons cannot get into this state; drills can. Two enforcement models for one problem.
**Fix:** add `assertValidDrills` mirroring `assertValidCourse` (lessons/validate.ts:243) and wrap the export: `export const DRILLS = assertValidDrills([...])`.

### F12. One identity, two constants: `DRILLS_COURSE_ID` and `COURSE_ID` are both `'first-tack-v1'`, kept equal only by a comment ✋
**Severity:** P3 (data-orphaning risk on divergence) · Merges a state-integrity duplicate.
**Sites:** [drills/content.ts:12](src/drills/content.ts#L12), [lessons/content/index.ts:17](src/lessons/content/index.ts#L17), [DrillRunner.tsx:18](src/drills/DrillRunner.tsx#L18)+[:21](src/drills/DrillRunner.tsx#L21) — DrillRunner imports **both**, using `COURSE_ID` for the review feed (l.120) and `DRILLS_COURSE_ID` for results (l.188) in the same component.
**Standard:** single source of truth for a persisted namespace key; review/schema.ts's own ID-STABILITY contract makes these strings load-bearing storage identities.
**Why it matters:** edit either without the other and drill results, progress, and review cards silently split namespaces. No test catches it.
**Fix:** one constant in a tiny shared module (`src/lessons/courseId.ts` or `src/app/courseId.ts` — the same module F15 needs for the bundle split); delete `DRILLS_COURSE_ID`.

### F13. App-level view routing lives in src/lessons/modeParam.ts ✋
**Severity:** P3 · **Sites:** [modeParam.ts:6](src/lessons/modeParam.ts#L6) (`type View = 'free-sail' | 'lessons' | 'drills'` — two of three views aren't lessons), [AppShell.tsx:2](src/app/AppShell.tsx#L2) (the only runtime consumer)
**Standard:** module layout — `src/app/` owns shell/routing concerns.
**Fix:** move `modeParam.ts` (+ its test) to `src/app/`; one import changes. Do it before the MCR-177 Review view adds a fourth `View` and someone adds a competing parser.

---

## P2 — performance

### F14. Sim incident ids are built from the resettable sim clock but deduped against a persisted ring — cross-session mistakes silently dropped ✋
**Severity:** P2 (corrupts the MCR-177/178 signal) · **Sites:** [classifier.ts:61](src/review/classifier.ts#L61) (`${kind}@${episodeStartT}` — sim time), [feed.ts:43](src/review/feed.ts#L43) (id from sim time, `at` from wall clock), [store.ts:107](src/review/store.ts#L107) (dedup against the *persisted* ring, which survives reloads)
**Standard:** MCR-176 ID-STABILITY contract (review/schema.ts:9-11): an id that dedups across reloads must be unique across runs; `kind@simTime` is only unique within one run of a clock that resets every relaunch (the codebase already fixed one bug from exactly this reset — MCR-255).
**Why it matters:** free-sail starts from a fixed seed + pre-roll, so an episode can start at the same `episodeStartT` in a later session; the ring still holds yesterday's id and the reducer no-ops — `occurrences` doesn't increment, `lastAt` doesn't advance. That silently corrupts the frequency/spacing signal the scheduler and mastery features will consume.
**Fix:** derive the id from the wall-clock `at` the feed already stamps (`${kind}@${now()}` computed once per episode in `recordSimMistake`) or salt with a per-page-load nonce. Within-run StrictMode dedup still works (one emission per classifier episode).

### F15. All lesson prose + course validation are statically imported into the first-viewport entry chunk, defeating the AppShell code-split ✋
**Severity:** P2 · **Sites:** [SimCanvas.tsx:11](src/app/SimCanvas.tsx#L11) (`import { COURSE_ID } from '../lessons/content'` — one string constant drags the whole content barrel), [lessons/content/index.ts:20](src/lessons/content/index.ts#L20) (`assertValidCourse` runs at module load, on free-sail startup), [AppShell.tsx:3](src/app/AppShell.tsx#L3) (`resolveDrill` pulls drill definitions into the entry), [DrillRunner.tsx:21](src/drills/DrillRunner.tsx#L21)
**Standard:** AppShell's own code-split contract ("lazy-loaded so their bundles and CSS code-split out of the Free-Sail/3D path") and the design requirement that the boat is under sail immediately.
**Why it matters:** build-verified: entry chunk is **801 kB (222 kB gzip)** and greps prove lesson-01 prose, validate.ts error strings, and drill ids are inside it; the lazy LessonView chunk is only 13.6 kB because its payload leaked into the entry. Course validation also runs synchronously before the boat can render.
**Fix:** extract `COURSE_ID`/`COURSE_VERSION` into a tiny constants module (same module as F12) imported by SimCanvas/DrillRunner/content barrel; move `resolveDrill` behind the lazy boundary (pass the `DrillRef` into the lazy chunk and resolve there). Entry sheds all lesson prose + validation + drill content.

### F16. Render loop draws the raw last fixed-step state with no interpolation — hero-boat judder on any display not locked to 60 Hz ✋
**Severity:** P2 · **Sites:** [loop.ts:46](src/render/loop.ts#L46) (reads `sim.state` directly post-tick), [sim/index.ts:139](src/sim/index.ts#L139) (accumulator remainder kept private, no prev-state exposed)
**Standard:** canonical fixed-timestep pattern ("Fix Your Timestep": render `prev + alpha·(curr−prev)`); the boat's motion quality is the product ("you feel the wind").
**Why it matters:** on a 120 Hz display (every current MacBook Pro) rAF fires ~8.3 ms while physics steps 16.7 ms, so `tick()` alternates 0-step and 1-step frames: boat/boom/wind cues freeze every other frame while the camera lerp and water time uniform (which use real per-frame dt) keep moving — visible micro-stutter of the hero against the water, worst on the highest-end displays.
**Fix:** expose `prevState` + `alpha()` from `createSimulator`; blend pos/heading/heel in loop.ts (wrapAngle-aware lerp for heading) before driving boatView/water/cameraRig. Additive behind the existing seam; unit-testable headlessly.

### F17. Every drill start/retry and free-sail relaunch rebuilds the entire GPU scene when only the sim seed and camera pose change ✋
**Severity:** P3 · **Sites:** [DrillRunner.tsx:241](src/drills/DrillRunner.tsx#L241) (`beginAttempt()` ends in `rebuild()` — including the *first* Start click, double-building the scene created at mount l.206), [DrillRunner.tsx:213](src/drills/DrillRunner.tsx#L213), [SimCanvas.tsx:210](src/app/SimCanvas.tsx#L210) (relaunch → rebuild), [scene.ts:61](src/render/scene.ts#L61) (each createScene pays new WebGLRenderer + shader compiles + PMREM sky bake + 256² CPU water-normal synthesis + full sloop build)
**Standard:** MCR-167 one-owner-per-concern — "recover a lost GL context" and "reseed the boat/camera" are different concerns sharing one heavyweight path.
**Why it matters:** retry is the core drill loop; each click pays a ~50–150 ms main-thread hitch plus dispose churn, and entering any drill pays scene construction twice.
**Fix:** keep `rebuild()` solely for `webglcontextrestored`; give CameraRig a `reseed(pos, yaw)` so beginAttempt/relaunch just reseed sim, rebind controls, swap gate markers, and reseed the camera. The per-frame mirroring already handles the rest.

### F18. No vendor chunk — three.js is cache-busted on every app-code change and the 500 kB warning fires permanently ✋
**Severity:** P3 · **Sites:** [vite.config.ts:6](vite.config.ts#L6) (no build section)
**Why it matters:** three + react dominate the 801 kB entry and change only on dependency bumps; without a split every deploy invalidates all 222 kB gzip for returning users, and the permanent chunk-size warning trains everyone to ignore the reporter.
**Fix:** split `three` (and react/react-dom) into a vendor chunk in vite.config.ts. Do together with F15.

### F19. devicePixelRatio re-read only inside resize() — dragging the window between 1x/2x monitors leaves the canvas at the stale ratio ✋
**Severity:** P3 · **Sites:** [scene.ts:122](src/render/scene.ts#L122), [SimCanvas.tsx:215](src/app/SimCanvas.tsx#L215) (resize driven solely by window `resize`; grep confirms zero `matchMedia` anywhere)
**Why it matters:** desktop-only product on the MacBook + external monitor norm: the hero scene renders blurry (1x on a 2x panel) or over-renders 4× fill until an unrelated resize — against both the golden-hour bar and the `maxPixelRatio: 2` fill budget.
**Fix:** a re-arming `matchMedia('(resolution: …dppx)')` change listener next to the resize listener (in the F4 shared shell), calling the existing `handles.resize(...)`.

---

## P2 — state & data integrity (smaller)

### F20. TutorStrategy "never hangs" claim is half-implemented — no timeout exists ✋
**Severity:** P3 (bites when MCR-181 lands) · **Sites:** [CheckpointBlock.tsx:33](src/lessons/blocks/CheckpointBlock.tsx#L33) (comment claims "errors **or times out** — the panel never hangs"), [CheckpointBlock.tsx:183](src/lessons/blocks/CheckpointBlock.tsx#L183) (bare `await tutor.next(...)`, catch handles rejection only), [checkpointSession.ts:66](src/lessons/checkpointSession.ts#L66) (awaitingTutor blocks select AND submit — a hung promise is a permanent dead-end)
**Standard:** the TutorStrategy seam contract (tutor.ts, tutor-engine-patterns.md): "a live LLM tutor drops in behind the same async contract" — a networked strategy can *hang*, not just reject; the shell owns liveness. Everything else about the seam is LLM-ready (Promise interface, rejection fallback, stale-resolve guards, duplicate-submit guard); this is the one leaked assumption.
**Fix:** `Promise.race([tutor.next(ctx), rejectAfter(TUTOR_TIMEOUT_MS)])` reusing the existing catch → `tutorMoveFailed` path (`reqRef` already makes a late real resolve harmless). Document settle-or-be-cut-off on the interface.

### F21. Every `save*` returns `{ok}` as the designed quota-failure signal — zero call sites read it ✋
**Severity:** P3 · **Sites:** [LessonView.tsx:47](src/lessons/LessonView.tsx#L47), [DrillRunner.tsx:189](src/drills/DrillRunner.tsx#L189), [SimCanvas.tsx:98](src/app/SimCanvas.tsx#L98) — grep-confirmed: no non-test site consumes any save/record return value.
**Standard:** the stores' own contract ("signals via the return value rather than throwing") — a signal with no consumer is a contract half-implemented.
**Why it matters:** on QuotaExceededError or disabled storage a sailor keeps completing checkpoints while nothing persists; next load, hours of progress are gone with zero hint.
**Fix:** one uniform consumer-side behavior — minimally a one-time `console.warn` per store; ideally a single hairline notice from LessonView's save effect. If quota loss is accepted as a non-event, delete the return values instead — an unread signal implies handling that doesn't exist.

### F22. Corruption backups accumulate forever under timestamped keys nothing reads, prunes, or restores ✋
**Severity:** P3 · **Sites:** [progress.ts:232](src/lessons/progress.ts#L232), [store.ts:143](src/review/store.ts#L143), [results.ts:81](src/drills/results.ts#L81); `removeItem` is required by all three `StorageLike` interfaces yet never called anywhere in src (grep-confirmed).
**Standard:** the stores' own quota discipline (INCIDENT_RING / MAX_REVIEW_CARDS / RESULTS_PER_DRILL exist to bound localStorage); dead contract surface.
**Fix:** keep exactly one backup per store under a fixed `${key}:backup` key (overwrite per event — also makes recovery discoverable), or prune `:backup:*` on write; either use `removeItem` for pruning or drop it from the interfaces. Fold into the F3 helper.

---

## P2 — test quality

### F23. Audio-coach cue logic has zero coverage — the tests stub the seam the feature exists for
**Severity:** P2 · **Verified (adversarial).** The gap that hid F1.
**Sites:** [audioCoach.test.ts:41](src/drills/__tests__/audioCoach.test.ts#L41) (fake synth + frozen clock, `speak()` primitive only), [DrillRunner.tsx:249](src/drills/DrillRunner.tsx#L249) (the untested cue production in `pushHud`)
**Standard:** project fact — rAF/speech don't run in the headless preview, so drill-runtime speech behavior is trustworthy via unit tests alone; green-theater rule (mocks must not stub away the featured seam).
**Fix:** extract cue production from `pushHud` into a pure `cueForEval(drill, evalState)` returning a stable cue per grading phase, and test that a realistic changing eval stream produces a bounded utterance sequence (this is also the F1 fix's natural shape).

### F24. Audio-coach dedupe-window expiry never exercised — the fake clock is frozen at one instant ✋
**Severity:** P3 · **Sites:** [audioCoach.test.ts:28](src/drills/__tests__/audioCoach.test.ts#L28) (`nowMs: () => 1000` for the whole harness — re-verified; `now - lastAt` is always 0, so the re-allow branch of the 4500 ms window has zero coverage)
**Fix:** mutable harness clock (`let t = 1000`), one test: speak → true, at t+4499 → false, at t+4501 → true (pins `duplicateWindowMs` while at it).

### F25. atmosphere.test.ts wraps construction in try/catch-return — a regression silently passes
**Severity:** P2 · **Verified (adversarial).**
**Sites:** [atmosphere.test.ts:51](src/render/__tests__/atmosphere.test.ts#L51), [:71](src/render/__tests__/atmosphere.test.ts#L71), [:91](src/render/__tests__/atmosphere.test.ts#L91)
**Standard:** green theater — a test that can exit before its first `expect()` is unfalsifiable. The file's own header says construction succeeds headlessly, so the insurance costs exactly the failure it should catch (a refactor making createSky/createWater throw off-GPU turns three tests into silent no-ops).
**Fix:** delete the try/catch wrappers and call constructors directly; if a GL-dependent environment ever appears, use an explicit `it.skipIf(noHeadlessGL)` so skips are visible.

### F26. The sim-step → DrillSample mapping is copy-pasted into the integration test instead of testing the production mapping
**Severity:** P2 · **Verified (adversarial).**
**Sites:** [content.test.ts:25](src/drills/__tests__/content.test.ts#L25) vs [DrillRunner.tsx:149](src/drills/DrillRunner.tsx#L149) — character-for-character parallel today.
**Standard:** drill-system pattern (pure evaluator fed via the onStep seam); an integration test must exercise the shipped seam, not a private re-implementation. content.test.ts is the suite's crown jewel — real keyboard scripts through the real sim — but the glue it validates is its own copy.
**Fix:** export `drillSampleFromStep(state, frame, events): DrillSample` from evaluator.ts; use it in both DrillRunner and the test; delete the test-side copy.

---

## P2/P3 — UI standards (DESIGN.md compliance)

The pattern: **lessons.css is compliant Cat's Paw; everything that shipped before or beside it (free-sail HUD, onboarding, drills chrome, diagrams, coach nudge) is still the pre-canon skin.** One re-skin pass over `index.css` + `onboarding.css` + `drills.css` + `diagrams.css` + `coach-nudge.css` closes most of F27–F40 at once.

### F27. The first viewport ships a pre-Cat's-Paw design system: coral/teal accents, Georgia/system fonts, dark glows instead of ink halos
**Severity:** P2 · **Verified (adversarial, adjusted).**
**Sites:** [index.css:46](src/index.css#L46), [:57](src/index.css#L57), [:101](src/index.css#L101), [:203](src/index.css#L203), [:352](src/index.css#L352), [:438](src/index.css#L438); [onboarding.css:5](src/onboarding/onboarding.css#L5), [:69](src/onboarding/onboarding.css#L69), [:211](src/onboarding/onboarding.css#L211); [diagrams.css:11](src/diagrams/diagrams.css#L11) (`--coral`)
**Standard:** DESIGN.md color table (named palette only), typography (all four canonical faces absent — Georgia and ui-sans-serif instead), halo rule (cream-on-dark glows instead of Tar-ink-with-Sailcloth-halo).
**Why it matters:** this is the surface the whole "you feel the wind" thesis is judged on, and it ships a different product's skin; every new surface copies whichever skin it sees first.
**Fix:** re-skin `index.css`/`onboarding.css` to the approved grammar — Tar `#1C2422` strokes/labels with the ~1.5px Sailcloth halo over the scene, B612 uppercase letterspaced labels, B612 Mono tabular numerals, Fraunces (SOFT/WONK 0) display, Buoy Orange as the single accent carrying Tar ink.

### F28. Glass/blur panels and scrims over the 3D scene — the named, banned failure mode
**Severity:** P2 · **Verified (adversarial).**
**Sites:** [index.css:267](src/index.css#L267), [:294](src/index.css#L294), [:325](src/index.css#L325), [:374](src/index.css#L374), [:465](src/index.css#L465); [onboarding.css:32](src/onboarding/onboarding.css#L32), [:236](src/onboarding/onboarding.css#L236); [coach-nudge.css:18](src/review/coach-nudge.css#L18)
**Standard:** Standing Refusals: "No glass panels, scrims, blurs, or glassmorphism over the 3D scene"; halo rule: "no dimming a single pixel of the world". Eight components blur or dim the world today.
**Fix:** delete every `backdrop-filter` and translucent dark panel; replace with haloed ink on transparent ground. Buttons become ink-outline chart objects.

### F29. Drill briefing/debrief is a scrim + glass modal, not the specified logbook entry
**Severity:** P2 · **Verified (adversarial).**
**Sites:** [drills.css:77](src/drills/drills.css#L77), [:84](src/drills/drills.css#L84), [DrillDebrief.tsx:35](src/drills/DrillDebrief.tsx#L35)
**Standard:** DESIGN.md Surfaces spec for debriefs (date line, conditions in B612 Mono, gap in tutor italic, Fraunces stamp 2° off-axis) + no-dimming rule.
**Fix:** restyle as a sailcloth logbook entry; drop the scrim — heave the boat to behind it (DESIGN.md Motion: heaving-to IS the pause).

### F30. Tutor voice in the wrong face in both tutor surfaces
**Severity:** P2 · **Verified (adversarial).**
**Sites:** [lessons.css:377](src/lessons/lessons.css#L377) (checkpoint coach text upright, not italic), [coach-nudge.css:15](src/review/coach-nudge.css#L15) + [CoachNudge.tsx:15](src/review/CoachNudge.tsx#L15) (a system-sans rounded chat bubble — the literal banned artifact)
**Standard:** "The tutor speaks only in Literata italic … never a chat bubble."
**Why it matters:** the italic voice is the tutor's identity; MCR-181's LLM tutor inherits whichever presentation exists.
**Fix:** `font-style: italic` on `.lesson-tutor-text`; restyle `.coach-nudge` as haloed Literata-italic marginalia ink (no background, no blur, no radius).

### F31. No live numeral uses B612 Mono — the font is never even loaded
**Severity:** P2 · **Verified (adversarial).**
**Sites:** [index.css:142](src/index.css#L142) (HUD readouts in Georgia italic), [drills.css:26](src/drills/drills.css#L26) (drill live line in proportional B612), [lessons.css:8](src/lessons/lessons.css#L8) (the only @font import — no B612 Mono in it; `grep -rn 'B612 Mono' src index.html` → zero)
**Standard:** "Data/Instruments: B612 Mono, tabular-nums. All live numerals: HDG, kn, AWA, TWS, VMG."
**Fix:** load B612 Mono on the sim path; apply with `font-variant-numeric: tabular-nums` to `.hud-stat-value` and `.drill-live`.

### F32. Fonts are loaded only inside the lazy lessons chunk — `?view=drills` renders system fallbacks
**Severity:** P2 · **Verified (adversarial).** Merges a perf-pass duplicate.
**Sites:** [lessons.css:8](src/lessons/lessons.css#L8) (sole @import), [drills.css:17](src/drills/drills.css#L17)/[:91](src/drills/drills.css#L91) (references Fraunces/B612), [AppShell.tsx:72](src/app/AppShell.tsx#L72)
**Why it matters:** whether the drill surface renders in Fraunces or Times depends on navigation history.
**Fix:** move shared webfont loading to `index.html` (families the sim/drill path needs); keep lesson-only weights in the lesson chunk. Coordinate with F31's B612 Mono addition and DESIGN.md's loading string.

### F33. Chart Magenta is used nowhere — both no-go wedges are Port Red with no hatching
**Severity:** P2 · **Verified (adversarial).**
**Sites:** [renderParams.ts:266](src/render/renderParams.ts#L266) (sim wedge), [diagrams.css:13](src/diagrams/diagrams.css#L13)/[:53](src/diagrams/diagrams.css#L53) (`--nogo`); `grep -rn c7327a src public` → zero hits.
**Standard:** DESIGN.md: "Chart Magenta #C7327A — the no-go zone: translucent fill, thin diagonal hatching, crisp outline." Every hue has one maritime job — overloading Port Red collides "you are stalled" with "restricted water".
**Fix:** switch both wedges to Chart Magenta with the chart grammar (hatched texture for the 3D wedge, SVG pattern for diagrams).

### F34. diagrams.css is a self-declared pre-merge shim that was never reconciled
**Severity:** P2 · **Verified (adversarial).**
**Sites:** [diagrams.css:2](src/diagrams/diagrams.css#L2) (header promises "the two reconcile on merge"), [:11](src/diagrams/diagrams.css#L11) (`--coral`), [:14](src/diagrams/diagrams.css#L14) (off-Tar ink `#16222e`), [:43](src/diagrams/diagrams.css#L43)/[:72](src/diagrams/diagrams.css#L72) (pure-white strokes — a Standing Refusal), [:16](src/diagrams/diagrams.css#L16) (system font), [:135](src/diagrams/diagrams.css#L135) (pill buttons), [ManeuverStepper.tsx:41](src/diagrams/ManeuverStepper.tsx#L41)
**Why it matters:** lessons embed these diagrams, so the compliant lesson page displays non-compliant ink.
**Fix:** reconcile tokens: `--ink` → Tar, `--coral` → Buoy Orange (drag-handle job), `#fff` → Sailcloth, labels → B612 with italic wind text (the cartography rule), stepper buttons → 2px.

### F35–F40. Remaining P3 design-compliance items
All verified; each stands alone if filed:

- **F35 Drill chrome off-palette** ([drills.css:129](src/drills/drills.css#L129), :132, :61, :146, :206, :30; [lessons.css:333](src/lessons/lessons.css#L333)) — desaturated stamp colors instead of bright Port/Starboard (the verdict language), a second blue toggle accent (three concurrent accent hues), cool grays, ad-hoc amber. Map to named palette; toggles' on-state → Buoy Orange. *(adjusted: lesson stamps use AA prose hexes where the spec says bright stamp hexes.)*
- **F36 Wind annotation species off-canon** ([renderParams.ts:248](src/render/renderParams.ts#L248)-249, :182) — steel-blue true-wind arrow, coral apparent-wind arrow, and a single coral telltale instead of red/green yarns. Telltales → Port/Starboard by side; arrows per the two-species spec. (Rendered-world water/sky colors are exempt; these are annotation ink.)
- **F37 Mobile media queries in a desktop-only app** ([index.css:503](src/index.css#L503), [:513](src/index.css#L513)) — ~50 lines of dead 780px/620px accommodation that *hides Relaunch and wind toggles* below 620px. Delete the 620px block; keep only the `max-height: 680px` short-window clause *(adjusted scope)*.
- **F38 19 border-radius declarations off the 2px canon** ([index.css:270](src/index.css#L270), :327; [onboarding.css:28](src/onboarding/onboarding.css#L28); [coach-nudge.css:12](src/review/coach-nudge.css#L12); [drills.css:86](src/drills/drills.css#L86); [diagrams.css:135](src/diagrams/diagrams.css#L135)) — pills/cards/bubbles; largely subsumed by the F27/F28 re-skin.
- **F39 favicon.svg is an off-brand purple blurred bolt** ([public/favicon.svg](public/favicon.svg), [index.html:5](index.html#L5)) — palette + blur + brand violations in the most-seen pixel. Replace with a chart-ink mark on Sailcloth.
- **F40 Fraunces SOFT/WONK unpinned in drills.css** ([drills.css:91](src/drills/drills.css#L91), :117, :176) — the contract word is "always", and this exact failure shipped once before (Decisions Log 2026-06-12). Add the pin or a shared utility class. Also **two-oranges** ([lessons.css:286](src/lessons/lessons.css#L286)): selected choice ring + Check button are orange simultaneously — restyle selection in Tar ink *(adjusted: not Teak — Teak is banned on buttons)*.

---

## P3 — dead code (all grep-verified, pure deletions)

- **F41 Six dead RENDER_PARAMS.palette keys** ([renderParams.ts:147](src/render/renderParams.ts#L147)-162) — including the superseded gelcoat-hull trio with ~15 lines of authoritative-sounding tuning prose about colors the renderer never draws. The file is the first stop for boat-visual work; dead canon corrupts it. Delete; point `windViz.particles.color` at the palette so `spindrift` lives once.
- **F42 `Course` interface in drills/schema.ts** ([drills/schema.ts:95](src/drills/schema.ts#L95)) — zero users, name-collides with the real lessons `Course`; an autocomplete trap sitting in a file MCR-178 will read as "the contract". Delete.
- **F43 `knotsToMs`** ([sim/vec.ts:35](src/sim/vec.ts#L35)) — defined, star-re-exported through the barrel, never called (its twin `msToKnots` has 5 real uses). Delete.
- *(F9's barrel trim is the bigger dead-export item; F13/F44-F45 below are placement, not deletion.)*

## P3 — module placement

- **F44 Keyboard/controls layer lives in render/** ([controls.ts:1](src/render/controls.ts#L1); consumers [onboarding/steps.ts:1](src/onboarding/steps.ts#L1), [Onboarding.tsx:2](src/onboarding/Onboarding.tsx#L2)) — the module's own docstring says it's DOM-free feel logic; onboarding imports render/ for a non-rendering concern, muddying the real boundary-audit signal. Move to `src/input/` (or `src/app/`), passing ControlRates in from RENDER_PARAMS at the call site.
- **F45 seedSimulator is pure sim scenario misfiled in render/** ([seedSimulator.ts:1](src/render/seedSimulator.ts#L1) — sole import is `'../sim'`; body is `createSimulator({...}) + stepN(480)`) — the free-sail opening scenario is curriculum tuning hidden behind a render/ path; its test is a physics test living in render/__tests__. Move to `src/app/` (or expose as a sim scenario helper); move the test with it.
- **F46 Deep imports bypass the sim barrel** ([SimCanvas.tsx:4](src/app/SimCanvas.tsx#L4), [evaluator.ts:3](src/drills/evaluator.ts#L3), [DrillRunner.tsx:5](src/drills/DrillRunner.tsx#L5) + 2 tests) — five sites import `FIXED_DT`/`SimFrame` from `sim/integrator` directly while also importing from `'../sim'` in the same file. Point them at the barrel; optionally add a `no-restricted-imports` rule for `src/sim/*` to hold the seam.

---

## Do these first — top 10 by leverage

Ordered by (risk removed × code deleted × future work unblocked). The first two are correctness; everything after prefers deletions and pattern-collapses.

1. **F1 + F23 — fix the audio-coach speech flood and test the cue stream.** It's on the current unmerged branch; the feature is unusable in its headline case, and the fix (pure `cueForEval` + latest-wins speak) is small.
2. **F2 — deep-validate stored records and try/catch `feed.apply`.** One corrupt localStorage record currently freezes the sim permanently. Regression tests exist already (the four probe payloads).
3. **F3 (+F22) — `createPersistedStore<T>` helper.** Deletes ~200 lines, heals the drills migrate-seam drift, gives F2's deep-validation one home, fixes backup-key accumulation, and is the store MCR-177/178 will copy — build it before they do.
4. **F10 — `"strict": true`.** Verified zero-error today. One line; locks in discipline the code already has, before the next milestone's code doesn't.
5. **F4 + F5 (+F6, +F19) — extract the shared sim-surface shell and nudge presenter.** Deletes ~170 lines of safety-critical duplication that has already drifted; the third sim surface (MCR-177 review player) then gets it for free. Fold the gate markers into render/ and the DPR listener while the shell is open.
6. **F15 + F12 + F18 — un-leak the entry chunk.** A tiny courseId module (kills the duplicate constants), `resolveDrill` behind the lazy boundary, and a vendor chunk. Directly serves the "boat under sail immediately" design requirement; ~all lesson prose leaves the first-viewport path.
7. **F27 + F28 + F31 + F32 — the Cat's Paw re-skin of the free-sail HUD and onboarding** (one CSS pass: ink+halo instead of glass, B612/B612 Mono loaded and applied, palette hexes). Largest single design-debt item; F29/F30/F35/F38 shrink dramatically once the grammar exists in index.css to copy.
8. **F9 + F41 + F42 + F43 — trim the sim barrel and delete dead code.** Pure deletion; makes the real sim contract legible right before three milestones bind to it.
9. **F11 — `assertValidDrills` at module load.** Ten lines; collapses two enforcement models into the one the validator's own header promised.
10. **F16 — fixed-step render interpolation.** The hero boat stops micro-stuttering on 120 Hz displays; additive behind the Simulator seam and headlessly testable.

Everything not fixed inline should be filed to Linear (Mcraygroup) — each finding above is written to stand alone as an issue.
