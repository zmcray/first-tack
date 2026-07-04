---
Created: 2026-06-27T20:46:00-04:00
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-185
Linear Branch: zack/mcr-185-gltf-sloop-source-model-blender-separability-pass-rig
Task: Add a GLTF sloop source asset and rig provider behind the BoatRig contract
---

## Decision

Use a first-party GLTF source asset for this pass instead of downloading a third-party CC model. That avoids ambiguous license attribution and keeps the scope shippable while still landing the durable separability contract: named hull, mast, masthead mount, boom, jib, and rudder nodes gated by `validateRig`.

Keep the live scene on the procedural rig for now. Loading GLTF in the current renderer would introduce async scene replacement, disposal, and wind-cue rebinding risk. MCR-185's valuable boundary is the provider and validated source asset; runtime opt-in can be a separate small issue once there is product appetite to carry async loading UX.

## Implementation

- Expand the rig contract to include `mastheadMount` and keep the procedural rig satisfying it.
- Add a GLTF provider that loads a model, validates the required node names, wraps the model under the renderer's root/yaw/heel hierarchy, and returns live boom/jib/rudder/sail handles.
- Add a first-party GLTF source file and README documenting the separability pass and license posture.
- Test success adaptation, missing-node failure, loader error propagation, and the procedural rig's updated contract compliance.

## Self Review

- Feasibility: bounded to the boat provider modules and model docs.
- Scope: no scene lifecycle migration, no external asset download, no new dependency.
- Security/licensing: first-party asset means no unverified license metadata enters the repo.

## Outcome

Shipped in PR #35 with a validated GLTF provider, first-party separated GLTF mesh source, model-source README, updated `mastheadMount` contract coverage, and regression tests. Verification passed: focused boat tests, full Vitest suite, production build, and lint with the pre-existing CheckpointBlock warning.
