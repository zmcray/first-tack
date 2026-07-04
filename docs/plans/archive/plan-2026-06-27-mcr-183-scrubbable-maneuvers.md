---
Created: 2026-06-27T21:09:00-04:00
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-183
Linear Branch: zack/mcr-183-scrubbable-3d-maneuver-animations
Task: Make tack and jibe maneuver animations scrubber-driven
---

## Decision

Extend the existing `ManeuverStepper` rather than add a second animation surface. The app already embeds maneuver diagrams through lesson blocks; improving that component gives learners a scrubbable tack/jibe view wherever the authored maneuver data appears.

## Acceptance Criteria

- Tack and jibe diagrams can be scrubbed directly with a range control.
- Prev/next controls remain available and bounded.
- The maneuver view reads more like a 3D boat/sail animation than a flat pointer glyph.
- Existing lesson diagram embedding continues to work without schema changes.

## Implementation

- Add pure scrubber helpers for frame progress/index mapping.
- Add focused tests for the helpers and existing maneuver invariants.
- Upgrade `ManeuverStepper` with a range input and perspective SVG marks: water shadow, hull, mast, boom, sail panel, and projected path.
- Update diagram CSS for the scrubber and perspective marks.

## Self Review

- Feasibility: localized to diagrams and tests.
- Scope: no new routes, no Three.js scene lifecycle, no lesson schema changes.
- Design: keeps controls compact and touch-friendly.
- Accessibility: range input has an aria label; SVG keeps the existing descriptive label.

## Outcome

Shipped in PR #38 with scrubber helpers, range-driven maneuver stepping, upgraded perspective SVG marks, preserved prev/next controls, and focused tests. Verification passed: focused maneuver tests, full Vitest suite, production build, lint with the pre-existing CheckpointBlock warning, and local dev-gallery response check.
