---
title: Interactive lesson diagram patterns (M2 — 2D teaching layer)
date: 2026-06-14
type: architecture
tags: [svg, react, pointer-events, sign-convention, single-source-of-truth, sampling, stacked-prs, reusable-components]
issues: [MCR-173]
---

# Interactive lesson diagram patterns (M2 — The coach steps in)

Durable patterns from building the SVG teaching diagrams (points-of-sail wheel, live trim, tack/jibe steppers). Read before touching `src/diagrams/`. These are the 2D layer — pure React + SVG, **no Three.js** — and they reuse the headless `src/sim`, not the M1 render code.

## Branch an independent layer off `main`, not onto an unmerged stack

The 3D scene (M1) was a 4-PR stack still in review. These diagrams share nothing with it, so the branch was cut from `main` to avoid becoming a 5th link. The cost of that choice and how it was paid:

- `main` lacks M1's maritime-palette `index.css`, `Hud.tsx`, and `PROJECT.md`. So diagram styles live in a **self-contained `src/diagrams/diagrams.css`** with palette tokens that *mirror* M1's hex (`--coral #ea7a86`, `--sailcloth #f5eddc`, `--nogo #d94f46`) — they reconcile on merge instead of conflicting.
- The only file that overlaps M1 is `main.tsx`. Keep that change minimal: a `?gallery` query flag selecting `<DiagramGallery/>` vs `<App/>`. `App.tsx` stays byte-for-byte untouched.
- Route every shared color through the one token (`.diagram-wind-cue { fill: var(--coral) }`), never an inline hex, so the M1 palette reconciliation has a single touch-point.

## Single source of truth: derive visuals from the sim classifier — then snap to the exact crossing

The wheel must never disagree with the boat the learner sails, so band sectors are **derived by sampling `pointOfSail`** over `[0, π]` rather than re-listing the 60/80/110/150° thresholds. Two traps that cost a review cycle:

- **Don't trust the sampling grid for the boundary.** Recording the first sample whose class changed puts the sector edge up to one step (`0.5°`) past the true threshold — enough to desync the *painted wedge* from the *marker's label* (which classifies the exact angle). Fix: once a change is detected between two samples, **bisect to the exact crossing** (`refineBoundary`). Cheap, and it makes the "agrees with the sim" property exact, not approximate.
- **Classify the known angle directly.** The wheel already holds `windRad`; call `pointOfSail(windRad)` for the label/highlight. An earlier version round-tripped polar→SVG-vector→`atan2`→angle to reuse the pointer helper — pure indirection that reads as identity. Keep `windReadingFromPointer` for the *pointer* path only (where you genuinely start from a vector).

## Pure helper + thin wiring, with sign math quarantined (the named bug class, again)

Same discipline as M1's `frameAdapter`: all angle/geometry/clamp/classification math lives in pure, unit-tested helpers (`geometry.ts`, `trim.ts`, `maneuvers.ts`); the `.tsx` components only hold state + SVG.

- The boom's leeward sign was inline in `TrimDiagram` (`windAngleRad >= 0 ? -1 : 1`) — exactly the kind of sign expression that bites. The review extracted `boomSideForWind(): -1 | 0 | 1` into `trim.ts` with tests. It also returns **0 (centered)** in irons, fixing a teaching bug where the boom drew swung to leeward at head-to-wind. Lesson: a leeward-side helper has *three* states, not two.
- Convention for the SVG layer: angle `0` = straight up (bow/north), `+` = clockwise; SVG y grows downward, so `polarToSvg` is `{x: cx + r·sin, y: cy − r·cos}` and its inverse is `atan2(dx, −dy)`. Test with cardinal cases.

## Captured input needs an explicit release on capture loss (recurring bug class)

MCR-170 was stuck-keys-on-blur. The wheel's pointer drag is the **same shape**: a `dragging` flag set on `pointerdown` only cleared on `pointerup`/`pointercancel` gets stuck if capture drops some other way (OS gesture, context menu). Harden any captured-input handler with:

- `onLostPointerCapture` → clear the drag flag (the symmetric teardown for `setPointerCapture`).
- a button-less-move recovery (`if (e.buttons === 0) stop`) for a missed `pointerup`.
- a primary-button guard (`if (e.button !== 0) return`) so right-clicks don't start a phantom drag.
- a **center deadzone** — near the hub the angle is ill-defined (`atan2(0,0)` snaps to dead-astern); ignore updates inside a few px² so the marker can't teleport.

## Reusable components: the robustness lives at the entry points the plan forgot

These are props-driven so MCR-175 can embed them, and the entry points — not the happy path — are where the review found gaps:

- **Clamp initial state.** The stepper bounded its buttons but seeded `useState(initialFrame)` raw; an out-of-range prop crashes on first render. Clamp through the same helper the buttons use.
- **Guard non-finite props.** `clamp(NaN)` passes NaN straight through (its comparisons are both false), poisoning SVG coords with `null` and mis-classifying the sail as drawing. A malformed lesson prop should degrade to a safe state, not a broken render. `Number.isFinite` guards on the public helpers.
- Deferred to MCR-204/205: uncontrolled-from-prop reset (needs a `key` remount or controlled mode), multi-touch pointer-id modeling, `readOnly` toggled mid-drag, and code-splitting the dev gallery out of the prod bundle.

## Test posture (unchanged from the repo norm)

jsdom is not installed. Pure logic (geometry, classification, trim boundary, frame state, sign helpers) is unit-tested headlessly; pointer-drag + SVG rendering are **browser-verified** in the `?gallery` harness. Strengthen the pure tests at the boundaries the adversary attacks: pin sector edges to the exact sim crossing, bracket the luff threshold, bind the maneuver's centered frame to the through-the-wind heading (so an authored typo can't pass).
