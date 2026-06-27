# Mastery Read Model Pattern

- **Keep mastery derived until a writer is unavoidable.** MCR-178 reads lesson progress, drill results, and review cards without creating a new persisted store. That avoids a migration surface while the adaptive UI and feedback-fade policy are still unsettled.
- **Map old evidence explicitly.** Checkpoints and misconception ids are stable but not inherently skill-tagged, so the model accepts explicit `checkpointSkills` / `misconceptionSkills` maps and reports unmapped evidence instead of guessing from ids.
- **Tutor help changes weight, not correctness.** A correct checkpoint after `tell` is still positive evidence, but it is weak; mastery should distinguish "answered after being told" from a first-try or lightly prompted answer.
- **Make unlocks derived and visible.** Drill gating should read the lesson-completion store at launch/catalog time and keep locked drills visible with the prerequisite named; hiding them makes the learner's next step harder to discover.
- **Separate stages from scoring internals.** The read model can keep coarse machine levels for downstream behavior while exposing named stages (`unseen`, `apprentice`, `guru`, `master`) for learner-facing progress.
