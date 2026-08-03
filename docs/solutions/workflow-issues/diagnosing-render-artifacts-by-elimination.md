---
title: Diagnose render artifacts by elimination and measurement, not by reading shaders
date: 2026-07-28
category: workflow-issues
module: src/render
problem_type: workflow_issue
component: development_workflow
severity: high
applies_when:
  - A visual artifact appears in the 3D scene and its source is not obvious
  - Several layers (ocean, wake, boat, atmosphere) could plausibly be responsible
  - A fix "helps but does not remove" an artifact
  - A code review or critic reports that something is missing from a render
tags: [rendering, debugging, threejs, diagnostics, visual-qa, scene-graph]
---

# Diagnose render artifacts by elimination and measurement, not by reading shaders

## Context

During the AAA render push, four visual artifacts were reported in a row. In
every case the first diagnosis was reached by reading the relevant shader or
geometry and reasoning about what *should* produce that look. In every case
that diagnosis was wrong, and the resulting fix either did nothing or made
things worse:

| Reported | First (wrong) diagnosis | Actual cause |
|---|---|---|
| "boat is half underwater" | excessive heel; wrote a rail-down clamp | you could see *through* the deck to the sea; the boat was floating correctly |
| white speckle on the hull side | foam mask needed an inner fade | the wash sheet was sized to the **waterline** beam while the topsides flare outboard of it |
| white slab on the boat's side | a sail, the wake, the ocean backface | the cockpit liner **added two commits earlier** to fix the first artifact |
| "the ocean has no specular sun path" | the water BRDF was diffuse-only | the capture preset was aimed where the sun used to be |

The through-line: a render artifact is a *composition* of many layers, and the
layer you are currently reading is not privileged evidence about which one is
at fault. Reasoning from the shader outward reliably produces a plausible,
confident, wrong answer.

## Guidance

Reach for these three tools **before** opening a shader. Each answers a
question that reading code cannot.

### 1. Layer elimination — "which layer is it?"

Toggle one layer out of the scene and re-capture the exact same preset. The
artifact either survives or it does not. Two or three captures narrows a scene
of ocean + wake + boat + atmosphere + bay to a single owner.

```ts
// scene.ts — comment out one line, capture, restore.
// scene.add(wake.group)
```

Do this even when you are confident. The "white slab" investigation ruled out
the wake, both sails, and the ocean this way — three confident hypotheses, all
wrong, eliminated in about a minute each.

### 2. Material tinting — "which *mesh* is it?"

Once a layer is identified, tint one material a colour that appears nowhere
else and re-capture. If the artifact changes colour, it is that material.

```ts
const gel = gelcoatMaterial(0xff00ff, 0.3) // DIAG
```

This turned a half-hour of hypothesis-generation into one shot.

### 3. Scene-graph probe — "where actually is it?"

`scripts/diag.mjs` walks the live scene graph and reports world-space numbers:
sea height at the boat, hull root Y, heel and pitch in degrees, and the lowest
/ largest / most-outboard meshes with their material colour and bounding-box
size.

It settled the "boat is half underwater" report in one run:

```
seaHeightAtBoat: -0.011
rootY:           -0.029
heelDeg:          12.4
```

The boat was floating correctly and had been the whole time. Two commits of
heel clamping had been spent on a symptom of a completely different bug.

## Why This Matters

The failure mode is not "took a while to find." It is **shipping a fix for the
wrong cause**, which is worse than not fixing it:

- The rail-down heel clamp was arithmetically correct, well-commented, and
  addressed a problem that was not occurring.
- The wash inner-edge fade *reduced* foam-on-planking without removing it,
  which disguised a geometry error as a tuning issue and delayed the real fix.
- The cockpit liner added to close a see-through hole became the next reported
  artifact, because the fix was never verified from outside the boat.

Each wrong fix also adds a plausible comment explaining why it is right, which
makes the next reader (or the next session) more likely to trust it.

## When to Apply

- Any visual artifact whose owning layer is not certain.
- Whenever a fix "helps but doesn't remove" an artifact — a partial improvement
  usually means the mechanism is wrong and the magnitude is coincidental.
- Before accepting any critic or reviewer claim that something is **absent**
  from a render. Verify against a shot that would show it if it were present.
- After fixing a visual bug, re-capture the *other* presets. The cockpit-liner
  artifact existed for two commits because only the fixed view was re-checked.

## Examples

**Trap: capture presets are boat-local and cannot follow a world-anchored
light.** Presets store an eye/target in the boat's frame. When the atmosphere
workstream changed the sun's azimuth, the sun-facing presets kept aiming where
the sun used to be and framed empty sea. A critic then reported "the ocean has
no specular sun path" — confidently, and wrongly. The glitter corridor was
present in a different preset the whole time. Any preset that frames a
world-anchored feature must be re-aimed by the same delta when that feature
moves.

**Trap: `Box3.setFromObject` reads undisplaced geometry.** The sails are
parametric surfaces evaluated in the vertex shader (camber, twist, flutter). A
bounding box computed on the CPU reflects the base mesh, not what is drawn.
Probe output for shader-displaced meshes is a lower bound on truth, not truth.

**Pattern: prefer the widest section, not the nearest one.** The hull wash
sheet started at the hull's waterline half-beam, which is intuitive and wrong —
topsides flare outboard of the waterline (0.13 m vs 0.27 m at the stem), so the
sheet began *inside* the hull and its densest foam painted onto the planking.
Anything hugging a hull should key off the widest section so it clears at every
station under any heel, rather than being correct only where the flare is
small.

**Pattern: interiors are dark.** A cream-coloured panel closing an interior
void reads as a bright slab stuck on the outside of the boat the moment it
catches a grazing light. A near-black liner pulled inboard of the opening reads
as shadow if any of it shows — which is what it actually is.

## Related

- `docs/plans/2026-07-28-001-aaa-render-quality.md` — why the visual-capture
  harness exists and what it is for
- `docs/plans/2026-07-28-002-visual-critic-rubric.md` — the adversarial critic
  rubric, including its anti-sycophancy rules
- `scripts/shot.mjs` — deterministic preset captures (`npm run shot`)
- `scripts/diag.mjs` — the scene-graph probe described above
