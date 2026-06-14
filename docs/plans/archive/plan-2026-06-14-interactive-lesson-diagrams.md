---
Created: 2026-06-14
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-173
Linear Branch: zack/mcr-173-interactive-lesson-diagrams
Task: Interactive lesson diagrams — points-of-sail wheel (draggable wind), live trim diagram, tack/jibe steppers (manipulable SVG, PhET-style)
---

# feat: Interactive lesson diagrams (MCR-173)

## Summary

Three manipulable **SVG diagrams** that teach the invisible relationships of sailing by letting the learner drag and step through them (PhET-style implicit scaffolding): a **points-of-sail wheel** (drag the wind; see the boat's resulting point of sail + the no-go zone), a **live trim diagram** (adjust the sail; see attached flow vs luffing), and **tack/jibe sequence steppers** (step a maneuver frame by frame). Pure React + SVG — no Three.js. The "which point of sail / where is no-go" logic comes from the sim's `pointOfSail` + `NO_GO_HALF_ANGLE_RAD` (single source of truth), so the diagrams can never disagree with the simulator the learner also sails.

**Branches off `main`** (the merged physics core + Vite scaffold) — this is the 2D teaching layer, independent of the unmerged 3D scene chain (M1, PRs #1→#4), so it adds no new stacking. A thin dev gallery hosts the diagrams for now; the Lessons engine (MCR-175) embeds the components directly later.

---

## Problem Frame

The course half of First Tack promises "highly interactive" teaching, but nothing interactive exists yet. Points of sail, the no-go zone, sail trim, and the tack/jibe sequences are exactly the spatial/relational concepts that text and static images teach poorly and manipulables teach well (PhET's evidence). This issue builds the first interactive diagrams as **reusable, props-driven components** the lessons engine will embed.

The risk is not feasibility (SVG interaction is well-understood) but **discipline**: the manipulables must be constrained so exploration stays in teachable space (you can't drag into nonsense), decoration must be stripped (Mayer's coherence principle — every mark teaches), and the sailing logic must reuse the sim rather than re-deriving thresholds that would then drift from the real boat. There is no lessons engine yet, so these components need a minimal host to be developed and verified.

---

## Requirements

Traceable to the PRD "### Interactive lesson diagrams" (origin: `~/Documents/Work/30_Projects/First-Tack/docs/strategy/2026-06-12-first-tack-v1-prd.md`) and Linear MCR-173.

- **R1 — Points-of-sail wheel.** A wheel with the boat at center (bow up); the learner drags the wind around it; the wheel highlights the boat's current point of sail and the no-go zone, updating live. Drag is constrained to the wheel.
- **R2 — Live trim diagram.** A boat + sail at a given wind angle; the learner adjusts trim (sheet in/out); the sail shows **attached (drawing)** vs **luffing**, transitioning at the correct sail angle. Trim is constrained to a sensible range.
- **R3 — Tack/jibe sequence stepper.** Step (prev/next, and/or scrub) through the frames of a tack or a jibe; each frame shows the boat heading + which side the sail/boom is on. Bounded at the sequence ends.
- **R4 — Reuse the sim's sailing logic.** Point-of-sail classification and the no-go half-angle come from `src/sim` (`pointOfSail`, `NO_GO_HALF_ANGLE_RAD`, the band thresholds) — never re-implemented. Angle conventions match the sim (heading 0 = north +clockwise; angle off the bow, + = starboard).
- **R5 — Constrained, decoration-free manipulables.** Drag/step inputs are clamped to teachable ranges; visuals are minimal and purposeful (Mayer coherence); the maritime palette matches the HUD/DESIGN.
- **R6 — Reusable + hosted.** Components are props-driven (a lesson can pass initial state / lock an axis) and rendered in a thin dev gallery for development + verification until the lessons engine embeds them.

**Success criteria:** `npm test` green, `tsc -b` clean, `npm run lint` clean, `npm run build` succeeds; in the browser, dragging the wind updates the wheel's point-of-sail + no-go highlight, the trim diagram flips between attached/luffing at the right angle, and the stepper walks the maneuver; the wheel's classification matches `pointOfSail`. Screenshot verification of each diagram.

---

## Acceptance Criteria

Concrete, replacing the issue's "to be defined during build":

1. **AC1 — Wheel:** the points-of-sail wheel renders the boat (bow up) and a draggable wind marker; dragging it updates the highlighted point-of-sail sector and the ±`NO_GO_HALF_ANGLE_RAD` no-go wedge live; the highlighted sector equals `pointOfSail(angle)` for the dragged angle; the wind marker stays on the wheel (constrained).
2. **AC2 — Trim:** the trim diagram shows the sail attached when the trim is within the drawing window for the current wind angle and luffing when over-eased (or pinched), with the transition at the modeled boundary; the trim handle is clamped to its range.
3. **AC3 — Stepper:** the tack/jibe stepper advances through its frames via prev/next (and/or a scrubber); each frame shows the correct heading + boom side; prev at frame 0 and next at the last frame are no-ops (bounded).
4. **AC4 — Single source of truth:** point-of-sail bands + no-go half-angle are imported from `src/sim`; a test asserts the wheel's classification matches `pointOfSail` across representative angles (a wrong-by-re-implementation drift fails).
5. **AC5 — Constrained + clean:** all drag/step results are clamped (unit-tested); decoration is minimal; palette matches the HUD coral/cream/maritime tokens.
6. **AC6 — Reusable + hosted:** the three components are props-driven and render in a dev gallery view; no lessons-engine coupling.
7. **AC7 — Gates:** `npm test`, `tsc -b`, `npm run lint`, `npm run build` green; browser-verified drag/trim/step with screenshots.
8. **AC8 — Scope:** branches off `main`; no lessons engine, no Socratic tutor, no 3D scene, no `src/sim` change.

---

## Key Technical Decisions

- **KTD1 — Pure angle/geometry helpers, thin pointer wiring.** A shared module holds the pure math: polar↔SVG coordinate conversion (angle → point on a circle of radius r, in the sim's angle convention), pointer-position → constrained wind angle, point-of-sail classification (delegating to `pointOfSail`), trim attached/luff boundary, and stepper frame state. Pointer/drag handlers in the components stay thin and call these. *Rationale:* jsdom isn't installed, so the testable logic must be pure (mirrors the M1 `frameAdapter`/`controls` discipline); the math is where bugs hide, not the JSX.
- **KTD2 — Reuse the sim for sailing truth.** Import `pointOfSail`, `NO_GO_HALF_ANGLE_RAD`, and the band thresholds from `src/sim`; convert with `toDeg`/`toRad`/`wrapAngle`. *Rationale:* the diagram must agree with the boat the learner sails; re-deriving "close-hauled starts at 45°" would drift. (R4.)
- **KTD3 — Trim model: reuse where clean, else a documented teaching model.** The trim diagram's attached/luff boundary reuses the sim's sheet→boom / luff relationship (`forces.ts` `boomAngleForSheet` / the luff grace band) where it maps cleanly to a 2D static diagram; where the full force model doesn't translate, use an explicitly-documented simplified teaching model (angle-of-attack window). *Rationale:* the teaching diagram needs legible attached/luff states, not the full aerodynamic model; keep it honest about which it is. Exact reuse boundary is an execution-time detail.
- **KTD4 — SVG, not canvas; React-controlled state.** Inline SVG (like the HUD) with React state for the manipulable value; no animation loop (interaction-driven). *Rationale:* SVG is declarative, accessible, crisp, and matches the existing HUD pattern; these diagrams don't animate continuously.
- **KTD5 — Dev gallery as a thin harness.** A minimal gallery view renders the three diagrams (dev + verification only); it's scaffolding the lessons engine supersedes, not a product surface. *Rationale:* the components need a host to build/verify against before MCR-175 exists; keep it thin so it's trivially removable/replaceable.
- **KTD6 — New `src/diagrams/` area, off `main`.** Components live in a new `src/diagrams/` (or `src/app/diagrams/`) module, branched off `main`. *Rationale:* the 2D teaching layer is independent of the 3D scene; branching off `main` keeps it out of the unmerged M1 stack.

---

## Out of Scope / Scope Boundaries

In scope: the three diagram components (R1–R3), their pure helpers (R4/R5), and the dev gallery host (R6).

**Explicit non-goals (kick-back rule — do not expand here):**
- **The Lessons engine / lesson player** (MCR-175) — these components are *embeddable*, but the lesson shell, navigation, and content are a separate M2 issue. The dev gallery is a harness, not the lessons UI.
- **The Socratic tutor** (MCR-174), drills (MCR-172), progress/mastery.
- **The 3D scene / Three.js** — diagrams are 2D SVG only.
- **Any `src/sim` change** — the sim's classification/constants are read-only inputs.
- **Authoring the full course content** — diagrams take props; lessons supply real content later.

### Deferred to Follow-Up Work
- Animated transitions between stepper frames (start static; add easing later if it teaches).
- Touch-specific gesture tuning (PRD treats touch as a v1 kill; pointer events cover mouse + basic touch).
- Accessibility pass (keyboard-operable manipulables, ARIA) beyond basic semantics — note for the lessons-engine integration.
- Capture the SVG-diagram + manipulable patterns with `/ce-compound` once landed.

---

## High-Level Technical Design

Shared shape across all three diagrams: a pure value model + clamp, a pure angle↔SVG geometry helper, and a thin SVG component whose only stateful job is the drag/step handler writing the clamped value.

```
pointer / button event
   │  (thin handler in the component)
   ▼
pure helper: clamp input → teachable value      ┐
pure helper: value → SVG geometry (polar→x,y)    │  unit-tested, no DOM
pure helper: value → sailing state               │  (classification delegates to sim.pointOfSail)
   │                                              ┘
   ▼
React state → re-render SVG (sectors, boat, sail, wind marker, highlight)
```

Points-of-sail wheel (the richest): boat fixed bow-up at center; the wheel's angular sectors are the point-of-sail bands (close-hauled / close-reach / beam-reach / broad-reach / run, mirrored port+starboard) derived from the sim thresholds; the no-go wedge spans ±`NO_GO_HALF_ANGLE_RAD` at the top (into the wind); a draggable wind marker rides the rim; the sector containing the wind angle highlights, and a label names the point of sail (from `pointOfSail`). Dragging is constrained to the rim (angle only).

---

## Implementation Units

Test-first (flow:standard): write the failing test before each unit's pure logic. Pure helpers (geometry, clamping, classification, frame state) are unit-tested headlessly; pointer-drag and visual rendering are browser-verified (jsdom absent — consistent with the M1 issues).

### U1. Shared diagram helpers (geometry, angle, clamping)
- **Goal:** The pure math every diagram needs: polar↔SVG conversion, pointer→constrained angle, and point-of-sail classification that delegates to the sim.
- **Requirements:** R4, R5 (foundation for R1–R3).
- **Dependencies:** none (uses `src/sim` from `main`).
- **Files:** `src/diagrams/geometry.ts` (new), `src/diagrams/__tests__/geometry.test.ts` (new).
- **Approach:** `polarToSvg(angleRad, radius, center)` → `{x, y}` honoring the sim's angle convention (0 = up/north/bow, +clockwise) mapped to SVG's y-down space; `clampAngleToWheel` / `clampTrim` (constrain to teachable range); `pointOfSailAt(angleRad)` delegating to `pointOfSail` (re-export, not re-impl) plus a helper giving each band's start/end angle for sector drawing, derived from the sim thresholds. Pure; SVG-coordinate math only (no DOM).
- **Patterns to follow:** `frameAdapter`-style pure helpers + compass-case tests; `Hud.tsx` SVG coordinate usage; `src/sim` `toDeg`/`toRad`/`wrapAngle`.
- **Test scenarios:**
  - `polarToSvg`: 0 rad maps to straight up from center (`y < center.y`, `x == center.x`); +π/2 maps to the +x (east/starboard) side; full quadrant set checked with `toBeCloseTo`.
  - `pointOfSailAt` equals `pointOfSail` for representative angles (0 → no-go; just past `NO_GO_HALF_ANGLE_RAD` → close-hauled; 90° → beam-reach; 180° → run) — asserts no re-implementation drift.
  - Band start/end angles derive from the sim thresholds (a changed sim threshold changes the sectors).
  - `clampAngleToWheel`/`clampTrim`: in-range passes through; out-of-range clamps to the bound; symmetric port/starboard.
- **Verification:** helpers pass; the wheel/trim/stepper can build on them without re-deriving any sailing constant.

### U2. Points-of-sail wheel
- **Goal:** The draggable-wind wheel showing point of sail + no-go.
- **Requirements:** R1, R4, R5.
- **Dependencies:** U1.
- **Files:** `src/diagrams/PointsOfSailWheel.tsx` (new), `src/diagrams/__tests__/pointsOfSail.test.ts` (new, for any wheel-specific pure logic), `src/index.css` (diagram styles).
- **Approach:** SVG wheel: boat glyph bow-up at center; colored sectors for each point-of-sail band (from U1) mirrored port/starboard; a translucent no-go wedge at the top (±`NO_GO_HALF_ANGLE_RAD`); a draggable wind marker on the rim wired through `clampAngleToWheel`; the live sector + a text label (from `pointOfSailAt`) highlight. Props: initial wind angle, optional locked/read-only. Thin pointer handlers (down/move/up) → angle via U1.
- **Patterns to follow:** `Hud.tsx` inline SVG + the HUD wind arrow; the maritime palette (coral accent, no-go warning red consistent with the 3D no-go wedge); pointer-capture pattern from `SimCanvas` camera drag.
- **Test scenarios:**
  - Pure: pointer offset from center → wind angle → `pointOfSailAt` returns the expected band; dragging into the top wedge classifies as no-go; the marker angle is clamped to the rim.
  - `Test expectation: visual` (browser) for the SVG rendering + live drag highlight.
- **Verification:** browser — drag the wind around; the highlighted sector + label track it and match the sim's classification; the no-go wedge sits at the top spanning ±40°.

### U3. Live trim diagram
- **Goal:** Show attached flow vs luffing as the learner trims.
- **Requirements:** R2, R4, R5.
- **Dependencies:** U1.
- **Files:** `src/diagrams/TrimDiagram.tsx` (new), `src/diagrams/__tests__/trim.test.ts` (new), `src/index.css`.
- **Approach:** SVG boat + sail at a given wind angle; a trim handle/slider (clamped) sets sheet/sail angle; a pure helper classifies attached vs luffing at the current sail angle (reusing the sim's sheet→boom / luff relationship where it maps cleanly — see KTD3 — else a documented teaching model). The sail renders drawing (curved/filled) vs luffing (flagging) accordingly; a label states the state.
- **Patterns to follow:** U1 helpers; sim `forces.ts` `boomAngleForSheet` / luff grace band (reuse where clean); HUD sail/telltale visual cues; palette.
- **Test scenarios:**
  - Pure: trim within the drawing window → attached; over-eased → luffing; pinched (over-sheeted into the wind) → luffing/stalled; the boundary sits at the modeled angle (assert the threshold, citing whether it's sim-derived or the documented teaching model).
  - Trim clamp: handle constrained to its range.
  - `Test expectation: visual` (browser) for the sail attached/luffing rendering.
- **Verification:** browser — easing/sheeting flips the sail between drawing and luffing at the right point; the handle can't leave its range.

### U4. Tack/jibe sequence stepper
- **Goal:** Step through a tack or jibe frame by frame.
- **Requirements:** R3, R5.
- **Dependencies:** U1.
- **Files:** `src/diagrams/ManeuverStepper.tsx` (new), `src/diagrams/maneuvers.ts` (new — the tack/jibe frame sequences as data), `src/diagrams/__tests__/maneuver.test.ts` (new), `src/index.css`.
- **Approach:** A maneuver is an ordered list of frames (each: boat heading + boom/sail side + a short caption), authored as data for the tack and the jibe. The stepper renders the current frame (SVG boat at the frame's heading, sail on the frame's side) with prev/next (and optionally a scrubber); a pure `stepFrame(index, dir, length)` clamps to `[0, length-1]`. Props: which maneuver, initial frame.
- **Patterns to follow:** U1 geometry for the boat-at-heading glyph; data-driven frames (like the buoy specs / RENDER_PARAMS data style); palette.
- **Test scenarios:**
  - Pure: `stepFrame` advances/retreats within bounds; next at last frame and prev at frame 0 are no-ops; jump/scrub to an index clamps.
  - The tack sequence crosses the bow (heading passes through the no-go) and the boom switches sides at the modeled frame; the jibe crosses the stern — assert the boom-side flip happens on the correct frame for each maneuver.
  - `Test expectation: visual` (browser) for the frame rendering.
- **Verification:** browser — stepping walks the maneuver; the boom switches sides at the crossing; ends are bounded.

### U5. Dev gallery host
- **Goal:** Render the three diagrams for development + verification.
- **Requirements:** R6.
- **Dependencies:** U2, U3, U4.
- **Files:** `src/diagrams/DiagramGallery.tsx` (new), `src/App.tsx` or `src/main.tsx` (a dev-only mount — e.g. a `?gallery` query flag or a dev route), minimal `src/index.css`.
- **Approach:** A simple page that renders each diagram with sample props and short headings. Mount it behind a dev flag (query param or env) so it does not replace the default free-sail app. Keep it a thin harness — no lesson navigation, no content system.
- **Patterns to follow:** `App.tsx` composition; keep the default export rendering the existing app unless the gallery flag is set.
- **Test scenarios:** `Test expectation: visual` — the gallery renders all three diagrams without errors. No new pure logic.
- **Verification:** browser — open the gallery flag; all three diagrams render and are interactive; the default app (free sail) is unaffected when the flag is off.

---

## Risks & Mitigations

- **Classification drift from the sim.** Mitigation: U1 delegates to `pointOfSail` and derives sectors from the sim thresholds; AC4 test asserts agreement.
- **Trim model honesty.** Mitigation: KTD3 — reuse the sim's luff relationship where clean; where simplified, document it as a teaching model and test the stated boundary, not a pretend-exact physics.
- **SVG drag fiddliness / coordinate sign errors.** Mitigation: all angle↔SVG math is pure + unit-tested (U1); pointer handlers stay thin; pointer-capture mirrors the proven SimCanvas camera drag.
- **Scope creep into the lessons engine.** Mitigation: explicit non-goal; the gallery is a thin dev harness, components are props-driven for later embedding.
- **Untestable interaction (no jsdom).** Mitigation: pure logic carries the unit coverage; drag/visual is browser-verified with screenshots (same posture as M1; the jsdom gap is tracked in MCR-194).

---

## Sources & Research

- Origin PRD: `~/Documents/Work/30_Projects/First-Tack/docs/strategy/2026-06-12-first-tack-v1-prd.md` → "### Interactive lesson diagrams" (PhET-style, constrained manipulables, strip decoration / Mayer coherence).
- Codebase seams (on `main`): `src/sim/telemetry.ts` (`pointOfSail`, `NO_GO_HALF_ANGLE_RAD`, band thresholds), `src/sim/vec.ts` (`toDeg`/`toRad`/`wrapAngle`), `src/sim/forces.ts` (`boomAngleForSheet` + luff grace band — for the trim model where it maps cleanly), `src/app/Hud.tsx` (inline-SVG patterns: wind arrow, compass ticks), `src/app/SimCanvas.tsx` (pointer-capture drag pattern), `src/index.css` (maritime palette + `.hud-*` conventions).
- Branch note: built off `main` (physics core MCR-167 + scaffold), independent of the unmerged M1 3D chain.
- Institutional learnings: `docs/solutions/2026-06-14-render-sim-patterns.md` (sign-convention discipline, pure-helper + thin-wiring pattern, sim-as-single-source-of-truth) applies directly to the angle/geometry math here.

---

## Outcome

**Shipped** as PR [#5](https://github.com/zmcray/first-tack/pull/5) (base `main`), MCR-173 → In Review. All 5 units landed test-first across 8 commits:

- `src/diagrams/` — `geometry.ts`, `trim.ts`, `maneuvers.ts` (pure, tested), `PointsOfSailWheel.tsx`, `TrimDiagram.tsx`, `ManeuverStepper.tsx`, `DiagramGallery.tsx`, self-contained `diagrams.css`; `?gallery` flag in `main.tsx`.
- **70 tests** green; `tsc -b`, ESLint, `vite build` clean. Browser-verified in the gallery (drag reclassifies, trim flips, steppers cross). No CI in repo — local gates are the bar.

**What the plan got right:** single-source-of-truth (sectors derived from `pointOfSail`), the pure-helper/thin-wiring split, branch-off-`main` + self-contained CSS, and the dev-gallery hosting decision all held through review.

**What the plan missed** (caught by the 6-persona review, fixed in `8271509`):
- Sampling the classifier put sector edges up to `0.5°` past the true threshold — needed **bisection to the exact crossing** so the painted wedge matches the label.
- Reusable-component robustness at the *entry points*: clamp `initialFrame`, guard non-finite props (`clamp(NaN)` passes through), center the boom in irons.
- The pointer drag was the **stuck-input bug class** again (cf. MCR-170): needed lost-capture reset, button-less-move recovery, primary-button guard, center deadzone.

**Residuals:** MCR-204 (dynamic-embedding hardening for MCR-175), MCR-205 (gallery out of the prod bundle).

**Learnings captured:** `docs/solutions/2026-06-14-lesson-diagram-patterns.md`.
