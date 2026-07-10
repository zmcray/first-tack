---
title: Authoritative Sailing State Drives Feel and Feedback
date: 2026-06-27
last_updated: 2026-07-10
category: architecture-patterns
module: sailing simulation and feedback
problem_type: architecture_pattern
component: frontend_stimulus
severity: medium
applies_when:
  - A simulated control must stay smooth across press, release, reversal, and different frame rates
  - A renderer or HUD needs to explain aerodynamic state without disagreeing with the force model
  - Binary physics flags produce abrupt or uninformative visual feedback
tags: [sailing-physics, authoritative-state, sail-luffing, telltales, frame-rate-independence]
---

# Authoritative Sailing State Drives Feel and Feedback

## Context

Sailing cues are trustworthy only when the sail cloth, telltales, and helm describe the same state that moves the boat. MCR-616 extends the original sail-visual rule from a binary whole-boat luff flag to a continuous, per-sail contract: `SailForceResult` exposes `luffSeverity`, `stallSeverity`, and `attachment` alongside the coarser classifier ([src/sim/types.ts](../../src/sim/types.ts#L118)).

The same rule applies to input. Keyboard steering is a command into a physical control state, not a series of unrelated rudder positions. The canonical control transition carries rudder position and velocity together ([src/render/controls.ts](../../src/render/controls.ts#L172)).

## Guidance

- Compute teaching signals where the force is computed. Luff severity fades through the camber-attachment band, stall severity rises through the foil stall blend, and calm air explicitly produces zero signal ([src/sim/forces.ts](../../src/sim/forces.ts#L92)). Keep a boolean classifier for curriculum logic; use continuous values for animation and diagnosis.
- Make instruments component- and side-specific. Each telltale is tagged with its sail and physical side. Apparent-wind sign selects the windward face; under-trim disturbs the windward yarn, separation disturbs the leeward yarn, and a deep luff disturbs both ([src/render/wind/sailTelltales.ts](../../src/render/wind/sailTelltales.ts#L42)).
- Map the same flow state into cloth pressure. Attachment fills an upwind sail, deep-run drag keeps a downwind sail drawing, and luff/stall severity progressively softens the draft without snapping at the boolean threshold ([src/render/boat/boatView.ts](../../src/render/boat/boatView.ts#L76)).
- Drive cosmetic motion from deterministic simulation time. Interpolate that time at the fixed-step/render boundary so 120 Hz displays do not repeat each 60 Hz wave or flutter phase ([src/render/interpolate.ts](../../src/render/interpolate.ts#L53)). Use elapsed-time-aware smoothing for instruments ([src/render/smoothing.ts](../../src/render/smoothing.ts#L1)).
- Give helm input one canonical state transition. The exact critically damped response preserves velocity through press, release, and reversal and produces the same result when an interval is split across frame cadences ([src/render/controls.ts](../../src/render/controls.ts#L58)). Avoid parallel helpers or tuning knobs that production does not consume.
- Keep steering feel in local-flow forces and continuous damping. Fore/aft lateral-resistance stations turn yaw into opposing local leeway, the rudder sees stern motion from yaw rate, and steady sail balance remains separate from rudder correction ([src/sim/forces.ts](../../src/sim/forces.ts#L145)).

## Why This Matters

A global luff flag cannot explain whether the main or jib is wrong, and a renderer-local boom-angle guess can recommend the opposite correction from the force model. Per-sail continuous state lets cloth pressure, spar shake, and telltales agree while changing progressively. Preserving rudder velocity likewise makes a release or reversal feel like moving a loaded tiller rather than toggling a sprite.

Deterministic simulation time keeps boat and sail presentation reproducible and pause-aligned, while elapsed-time-aware smoothing keeps instruments behaviorally close across 30/60/120 Hz displays. The result is one coherent teaching loop: input changes physical state; physical state moves the boat; every visible cue explains that state.

## When to Apply

- A real-time simulation has learner-facing instruments for hidden physical state.
- Several components can fail independently, such as main and jib or windward and leeward flow.
- Fixed-step physics feeds a variable-refresh renderer.
- A binary gameplay classifier exists, but the UI needs progressive behavior.

Cosmetic heave, pitch, and cloth ripple may remain presentation-only when they do not affect gameplay, provided they are deterministic functions of authoritative conditions and interpolated sim time. Conversely, any cue that represents force-producing flow belongs in the simulation contract.

## Examples

- On starboard tack, a main-only leading-edge luff lifts the windward main yarns while the jib remains quiet. A deep luff unsettles both faces. After the tack, apparent-wind sign swaps which physical face is windward.
- An over-trimmed jib raises `stallSeverity`; its leeward yarn tumbles and its cloth softens while the main remains independent.
- Releasing starboard helm sends a centered target through the same critically damped state while retaining rudder velocity. The physical rudder and hull damping settle the turn instead of snapping straight.
- Preserve powered-frame regressions. The `HDG 083` downwind case remains executable so visual realism changes cannot collapse a genuinely drawing sail.
- Preserve HUD safe zones at breakpoints. When the viewport narrows, yield optional panels and lift controls instead of overlapping pointer-enabled UI with display-only gauges.

## Related

- [Drill system patterns](./2026-06-15-drill-system-patterns.md) — the same fixed-step authority rule applied to grading.
- [Review feed patterns](./2026-06-16-review-feed-patterns.md) — continuous streams preserve dwell and severity better than sparse transitions.
- [MCR-616](https://linear.app/mcraygroup/issue/MCR-616/polish-sailing-realism-helm-response-sail-feedback-and-island) — active implementation issue for this refinement, pending merge.
