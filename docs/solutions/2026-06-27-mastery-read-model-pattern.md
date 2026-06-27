# Mastery Read Model Pattern

- **Keep mastery derived until a writer is unavoidable.** MCR-178 reads lesson progress, drill results, and review cards without creating a new persisted store. That avoids a migration surface while the adaptive UI and feedback-fade policy are still unsettled.
- **Map old evidence explicitly.** Checkpoints and misconception ids are stable but not inherently skill-tagged, so the model accepts explicit `checkpointSkills` / `misconceptionSkills` maps and reports unmapped evidence instead of guessing from ids.
- **Tutor help changes weight, not correctness.** A correct checkpoint after `tell` is still positive evidence, but it is weak; mastery should distinguish "answered after being told" from a first-try or lightly prompted answer.
