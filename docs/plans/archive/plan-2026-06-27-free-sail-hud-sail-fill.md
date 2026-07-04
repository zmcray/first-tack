---
Created: 2026-06-27T13:25:07Z
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-234
Linear Branch: zack/mcr-234-free-sail-hud-bottom-right-overlap-sails-read-becalmed
Task: Free-sail HUD bottom-right overlap and filled-sail visual read
---

# Free-Sail HUD + Sail Fill

## Problem

Free sail has two visual regressions:

- Bottom HUD chrome can collide with the course actions at smaller/wider edge cases, making trim/course controls read as overlapping.
- The boat can show healthy speed and wind while the main and jib read visually centered or limp instead of filled for the active point of sail.

## Acceptance Criteria

- The free-sail trim/tiller readout, course actions, logbook/relaunch controls, and wind-cue toggles occupy stable zones with no bottom-right collision.
- The sail meshes keep their frame and area visible while changing camber side; a filled sail should not visually collapse to a centerline sheet.
- Head-to-wind/in-irons frames still flatten the sail belly, preserving the luffing cue.
- Existing render/physics contracts stay unchanged: boom/jib angles still come from `SimFrame.rig`.
- Focused render tests and the full project verification suite pass.

## Plan

1. Add focused render regression coverage for the sail-fill read: filled sails keep full width/area while the belly flips by side, and head-to-wind frames flatten only the camber.
2. Update the procedural sail geometry / `boatView` transform so the centerplane sail frame remains visible and only the camber offset changes sides.
3. Harden the HUD bottom layout with explicit zones/responsive breakpoints so bottom-center indicators cannot collide with bottom-right actions.
4. Verify with focused tests, full tests/build/lint, and a browser smoke pass on the default free-sail view.

## Self-Review

- Feasibility: the render layer already exposes named sail meshes and a single `boatView.update` seam, so this is contained.
- Scope: no physics changes, no new UI surface, no lesson/drill routing changes.
- Security/data: no auth, persistence, network, or migration surface.
- Residual risk: browser visual polish is partly subjective; the testable invariant is that sail geometry no longer collapses while filled.

## Outcome

- Added MCR-234 render regression coverage for the reported powered downwind frame: east-ish heading, west wind, moving boat, filled sails.
- Changed `boatView` so non-luffing frames keep full sail belly while the sim's `frame.luffing` flag flattens the camber.
- Added defensive HUD breakpoints so the course card yields and bottom-right wind controls lift above the trim/tiller readout on constrained screens.
- Verified focused render tests, full tests, build, lint, and local HTTP smoke.
- Browser visual smoke was limited by this machine's headless WebGL failure (`THREE.WebGLRenderer: Error creating WebGL context`) and missing headed Playwright browser cache.
