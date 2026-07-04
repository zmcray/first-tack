---
Created: 2026-07-04
Flow: standard
Linear Project: First Tack
Linear Issue: none (ad hoc; user request "top tier sailing experience and physics engine")
Linear Branch: feat/sailing-physics-feel
Task: Upgrade boat movement + control feel — physical rudder, sail helm balance, tuned input rates
---

# Sailing physics & control feel upgrade

## Problem

Movement and controls feel arcade-y:

1. **Rudder is a bare moment coefficient** (`rudderMomentCoeff * δ * u|u|`):
   turns cost nothing (no rudder drag), the rudder never stalls, and there is
   no flow model — no yaw-rate feedback at the blade, crude sternway behavior.
2. **Sails produce zero yaw moment.** Real helm balance (main rounds up, jib
   bears away, ease the main to bear off in a puff) does not exist; the only
   weather helm is a small heel-proportional term.
3. **Rudder auto-centers fast (1.8 u/s)**, fighting fine course-keeping.

## Changes (all in `src/sim/` + `renderParams.controls`)

1. **Rudder as a real foil** (`rudderForce` in forces.ts): local flow =
   (u, v − r·lever), signed angle of attack = flow angle + deflection, thin
   plate `cl = sin 2α` (valid full-circle, so sternway steering reversal falls
   out naturally) with attached-flow scale below stall, drag `cd0 + (1−cos 2α)`
   along the flow. Force joins the surge/sway budget — hard-over now scrubs
   speed — and moment = −lever · Fy.
   New params: `rudderAreaM2`, `rudderLeverM`; `rudderMomentCoeff` removed.
2. **Sail lead yaw moments**: `mainCeLeverM` (aft, negative) and `jibCeLeverM`
   (forward, positive); moment += lever · sailFy. Tuned so a balanced
   close-hauled trim carries slight weather helm and easing the main bears away.
3. **Retune** yaw damping (the physical rudder is far more powerful than the
   old coefficient) and control rates (slower auto-center).

## Tests

New `steering.test.ts`: hard-over scrubs speed; yaw authority grows with speed;
sternway reverses the helm; main-only rounds up / jib-only bears away.
Entire existing suite (curriculum, review-regressions, telemetry) must stay green.

## Outcome

Shipped on `feat/sailing-physics-feel`. Physical rudder foil (speed-scaled
authority, stall + braking at hard-over, sternway reversal, flow-feedback yaw
damping), sail CE lead helm balance weighted by flow attachment, low-alpha
camber fade (the no-go zone now emerges from the cloth), tack/jibe telemetry
hysteresis (8 deg commit band), slower rudder auto-center. Retuned yaw damping
and drill test scripts to the responsive boat; stiffened the test helmsman.
Polar: 4.3 kn close-hauled / 6.1 kn beam / 4.6 kn run at 12 kn TWS; 90-deg
tack in ~4.7 s losing ~45% speed. Full suite 547/547 green.
