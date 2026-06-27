---
Created: 2026-06-27T21:02:00-04:00
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-182
Linear Branch: zack/mcr-182-conditions-variety-gusts-shifts-chop
Task: Add opt-in gusts, shifts, and chop
---

## Decision

Ship variable conditions as an opt-in Free Sail mode. Steady breeze remains the default so v1 fundamentals, lessons, drills, and existing deterministic tests stay stable. The varied mode is deterministic, local, and generated from the existing base environment plus simulation time.

## Acceptance Criteria

- Simulator supports `steady` and `varied` condition modes.
- `steady` mode is behavior-preserving.
- `varied` mode produces bounded gusts, wind shifts, and chop from a pure deterministic sampler.
- Free Sail exposes a HUD toggle for varied conditions.
- Wind visualization uses the live sampled wind, and water chop increases only in varied mode.

## Implementation

- Add `src/sim/conditions.ts` with pure condition sampling.
- Integrate the sampler into `createSimulator` while preserving the current default.
- Add condition readout/mode accessors and a setter to the simulator.
- Wire a HUD toggle in `SimCanvas`/`Hud`.
- Let `WaterHandles.update` accept a chop level and modulate water distortion.
- Add focused tests for sampler bounds, deterministic replay, and default steady behavior.

## Self Review

- Feasibility: all behavior is deterministic math; no network/assets.
- Scope: no lesson/drill defaults change.
- Design: one compact HUD toggle, not a new mode screen.
- Failure modes: varied conditions can be disabled immediately by returning to steady mode.

## Outcome

Shipped in PR #37 with deterministic steady/varied condition sampling, simulator mode plumbing, a Free Sail HUD toggle, live sampled wind for wind cues, and water distortion modulation from chop. Verification passed: focused sim condition tests, full Vitest suite, production build, lint with the pre-existing CheckpointBlock warning, and local dev-server response check.
