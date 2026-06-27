---
Created: 2026-06-27T21:15:00-04:00
Flow: standard
Linear Project: First Tack
Linear Issue: MCR-184
Linear Branch: zack/mcr-184-audio-coach
Task: Add opt-in spoken tutor cues during drills
---

## Decision

Implement audio coaching with the browser Web Speech API as an opt-in drill control. Do not autoplay audio. Do not add a network TTS provider or generated audio assets. Unsupported browsers degrade to a disabled/no-op coach.

## Acceptance Criteria

- Drill running UI exposes an Audio coach toggle.
- Enabling audio speaks a short start cue.
- While a drill runs, changed live coaching lines are spoken with duplicate throttling.
- Finishing a drill speaks a pass/fail cue.
- Cleanup cancels pending speech on unmount/disable.
- Speech behavior is covered with pure fake-synth tests.

## Implementation

- Add `src/drills/audioCoach.ts` with browser resolution plus a testable coach factory.
- Wire `DrillRunner` with an audio toggle, ref-backed coach instance, and lifecycle cleanup.
- Reuse existing drill live lines as the spoken cue source.
- Add CSS for the audio toggle alongside existing drill controls.

## Self Review

- Feasibility: browser-native API, no new dependency.
- Scope: drill runner only; no global app audio system.
- UX: explicit opt-in avoids surprise audio and satisfies browser gesture constraints.
- Failure modes: unsupported speech API falls back without breaking drill flow.

## Outcome

Shipped in PR #39 with a Web Speech API coach boundary, opt-in drill toggle, duplicate-throttled live-line speech, start/pass/fail cues, graceful unsupported-browser fallback, and focused fake-synth tests. Verification passed: focused audio tests, full Vitest suite, production build, lint with the pre-existing CheckpointBlock warning, and local drills-route response check.
