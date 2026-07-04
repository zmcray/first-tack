# Progressive Control Unlock Pattern

- **Filter actions before sim writes.** Gating belongs before `pressed` keys enter
  the controls handle; the simulator should only ever receive valid controls for
  the learner's current progression.
- **Keep unlock policy pure.** A derived `ControlUnlock[]` can power tests, HUD
  labels, and input filtering from the same source.
- **Locked controls stay visible.** The HUD should show which controls are locked
  and which lesson unlocks them; silent no-ops feel broken.
