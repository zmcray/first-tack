---
Created: 2026-06-27T20:55:00-04:00
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-179
Linear Branch: zack/mcr-179-polar-overlay-ui
Task: Add a live polar overlay UI while sailing
---

## Decision

Implement the polar as an HUD overlay driven by existing simulator readouts: true wind angle, true wind speed, and live boat speed. Do not touch the force model or use the polar curve to compute physics. The overlay is an instrument for teaching speed-vs-angle, not a source of truth for boat motion.

## Acceptance Criteria

- Free Sail HUD renders a compact polar diagram with the bow/upwind reference, no-go wedge, target speed curve, and live boat point.
- The live point updates from existing simulator readouts and shows speed as a fraction of target at the current true wind angle.
- The polar target curve is deterministic, tested, and never feeds back into simulator state.
- The overlay stays non-interactive so it does not block camera drag or sailing controls.

## Implementation

- Add a pure `polarOverlay` model module for angle normalization, target speed by TWA, SVG path generation, and live point math.
- Extend `HudModel` with a polar overlay model produced in `SimCanvas.pushHud()`.
- Render an SVG overlay in `Hud.tsx` and style it within the existing HUD visual language.
- Add focused unit coverage for polar math and HUD formatting.

## Self Review

- Feasibility: no scene/render-loop lifecycle changes.
- Scope: additive HUD UI only; no new routes, storage, or physics changes.
- Design: compact instrument, not a card-heavy panel; click-through and responsive.
- Security: no external data, no network, no secrets.

## Outcome

Shipped in PR #36 with a pure polar overlay model, HUD SVG instrument, live simulator-readout wiring, and focused unit coverage. Verification passed: focused polar tests, full Vitest suite, production build, and lint with the pre-existing CheckpointBlock warning. Browser screenshot tooling was not available in this workspace; the local dev server responded successfully.
