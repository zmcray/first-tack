# Dogfood Report — MCR-616 branch, whole-app scope

- **Date:** 2026-07-11
- **Branch under test:** `zack/mcr-616-polish-sailing-realism-helm-response-sail-feedback-and` (worktree branch `dogfood/mcr-616-entire-app`)
- **Scope:** user chose **whole app** (not just the MCR-616 diff), run in an isolated worktree
- **Baseline:** 563/563 unit tests green; dev server on :5199; 3D scene confirmed rendering in agent-browser

## Diff Summary (branch vs main)

MCR-616 "deepen sailing realism and feedback" (~1,800 lines):

- **Helm:** critically damped rudder motion (`stepRudderMotion`), release-snap removed via `neutralMoment` subtraction, emergent yaw damping from fore/aft lateral-resistance stations, retuned inertia/damping.
- **Sails:** continuous `luffSeverity`/`stallSeverity` drive progressive cloth pressure, flutter and boom shake scale with instability × wind.
- **Telltales:** paired red(port)/green(starboard) yarns per sail diagnosing under-trim (windward) vs over-trim/separation (leeward); tack-aware.
- **Camera:** chase ease-back bug fixed (explicit `returningToChase` flag instead of distance heuristic); dt-aware lerps.
- **HUD:** new apparent-wind row (gated on apparent layer toggle); free-sail HUD refresh 120ms → 50ms.
- **Sea/scenery:** deterministic heave/pitch from `conditions.chop`; islands rebuilt with irregular shorelines + consolidated palm meshes.
- Pure refactors: control-input restructure, smoothing helpers, rig telltale metadata.

## Personas (inferred — no STRATEGY.md/VISION.md in repo)

1. **Nervous adult beginner** ("first tack" learner): wants to understand wind and steering without jargon; cares about clear feedback, forgiving controls, never feeling locked out of the sandbox.
2. **Returning practicer:** finished lessons, drills unlocked; cares about honest drill evaluation, quick relaunch, believable boat feel.

## Flows tested

### F1 — First-run onboarding
```mermaid
flowchart TD
    A[Fresh load /] --> B[Sim mounts, boat pre-rolled]
    B --> C[Tour auto-opens: Steer]
    C -->|press A and D| D[Step 2: Trim W/S]
    D -->|press W and S| E[Step 3: Reset R]
    E -->|press R| F[Done card 'You're sailing']
    F --> G[Start sailing → onboarding:v1 = seen]
    C -->|Skip tour| G
    G --> H[Reload: tour does not reshow; 'How to sail' pill replays]
```

### F2 — Free sail realism (MCR-616 core)
```mermaid
flowchart TD
    A[Free sail] --> B[Hold A/D: rudder loads, boat turns steadily]
    B --> C[Release: rudder eases to center, no snap steer]
    A --> D[W/S trim: luff flutter when eased, soft sail when over-trimmed]
    D --> E[Telltales: windward yarn = under-trim, leeward = over-trim, swap on tack]
    A --> F[Toggles: no-go/true/apparent/telltales/wind field]
    F --> G{Apparent on?} -->|yes| H[HUD apparent row visible]
    G -->|no| I[Row hidden]
    A --> J[Conditions: Steady ↔ Varied chop → heave/pitch]
    A --> K[Drag orbit / wheel zoom → release → prompt chase return]
    A --> L[R / Relaunch reseeds]
```

### F3 — Course: lessons → gating → drills
```mermaid
flowchart TD
    A[HUD Lessons] --> B[TOC + Progress map]
    B --> C[L1 open, L2/L3 locked]
    C --> D[L1 blocks: prose/diagram/checkpoint/drill-link]
    D --> E{Checkpoint answer}
    E -->|wrong| F[Socratic ladder pump→hint→prompt→tell, scripted, no /api/tutor]
    E -->|correct| G[Ahoy! locked]
    G --> H[All checkpoints correct → L1 complete → L2 unlocks → … → L3 complete]
    H --> I[Drills d-hold/d-tack/d-jibe unlock]
    I --> J[Briefing → Start → running → evaluator terminal → debrief Task-Gap-Action]
    J --> K[Retry / Back to drills; result persisted]
    B --> L[Deep link ?view=lessons&lesson=id; locked id → TOC]
    A --> M[Browser back/forward restores view]
```

### F4 — Feedback loop
```mermaid
flowchart TD
    A[Sim mistakes: pinching / sustained luff] --> B[CoachNudge prompt, 7s show / 8s cooldown / 6 per session]
    C[Checkpoint miss / drill fail] --> D[Review-card candidates in first-tack:review store]
    D --> E[No consuming review UI in this build — producer only]
```

## Test Matrix & Results

| # | Scenario | Status | Notes |
|---|----------|--------|-------|
| S1 | First-run onboarding tour | **Pass** | Keys advance all 3 steps live; done card; `onboarding:v1="seen"`; no reshow on reload; replay pill + skip both work. |
| S2 | Helm feel: damped rudder, no release snap, R relaunch | **Pass** | Heading builds smoothly under held rudder; ~50° decaying carry after release, settles with no oscillation/drift; A/D symmetric from fresh state; R resets to 089. |
| S3 | Sail trim visuals: luff / over-trim softness | **Pass** | Head-to-wind: dramatic flogging + speed bleed. Over-trim on reach: heavy heel, 8.4→5.1 kn. Eased: progressive depower (8.4→2.5 kn). Paper cut: eased-sail flutter reads subtle from chase cam. |
| S4 | Telltales: paired yarns, windward/leeward, tack swap | **Pass** | Paired red/green yarns on both sails, swap sides across a real tack (089→288); logic also unit-tested. |
| S5 | Wind toggles + apparent HUD row gating | **Pass** | All 5 layers toggle; apparent row (`apparent wind · 20 kn`) appears only with layer on; no console errors. |
| S6 | Conditions toggle + heave/pitch | **Pass** | Label live-ticks (`Varied · 79→80% chop`), wind varies, hull visibly heaves/pitches; steady is calm. |
| S7 | Camera orbit/zoom + return-to-chase | **Pass** | Pointer-drag orbit works; release eases back to chase in ~5–10s; wheel zoom in/out works. |
| S8 | HUD readouts + course card collapse + Logbook | **Pass w/ findings** | 50ms readouts smooth. Card ×→pill→reopen persists (`ui:course-card`). Findings: Logbook button has no handler (dead); card+pill both hidden under 900×760 media rule. |
| S9 | Navigation, popstate, deep links, locked fallback | **Pass** | URL params correct; back/forward restore views; unlocked deep link opens lesson; locked deep link → TOC; unknown view → free sail. |
| S10 | Lesson 1 e2e + Socratic ladder + scripted tutor | **Pass** | Full pump→hint→prompt→tell ladder observed; same-selection re-check blocked; zero `/api/` requests (scripted mode); all checkpoints lock "Ahoy!". |
| S11 | Lesson gating chain + progress map | **Pass** | L2 unlocks after L1, L3 after L2; all complete via real UI clicks; progress map "2/7 mastered"; persists across reload. |
| S12 | Drill gating pre/post L3 | **Pass** | With progress cleared all 3 gated drills disabled + "Complete Points of Sail to unlock"; unlocked after re-completing L1–L3. |
| S13 | Drill run e2e + tack no false stall | **Pass w/ findings** | Full e2e PASS in the real browser (sheet in → 9s beat → 3s committed tack → gate): "Tacked and sailed clean through the gate." No false stall on a clean full-speed tack. Deterministic sim harness added as a regression test (commit `0446b5d`). See findings below. |
| S14 | Coach nudge (pinching/luff) | **Pass** | "What happened to your speed just now?" nudge fired on sustained head-to-wind luff in free sail; live-coaching toggle works in drills. |
| S15 | Narrow viewport + console sweep | **Pass** | No horizontal overflow at 375/768/1280; wind toggles gracefully hidden on mobile; zero console errors across every surface all session. |

Not exercised: hold-close-haul and jibe-through-gate drill passes (same evaluator machinery as the tack drill, which was the flagged risk), audio coach (no audio in headless), live Claude tutor (env-gated off by design in dev).

## What was fixed

No product-code bugs required fixing — every functional scenario passed. One test was **added** (not a fix, a guard):

- `src/drills/__tests__/tackDrill.dogfood.test.ts` (commit `0446b5d`): drives the real sim at 60 Hz with a keyboard-equivalent helm profile through the real drill evaluator and asserts the tack-through-gate drill ends `passed`. This pins the flagged MCR-616 risk (physics retune making the flagship drill unwinnable / false-stalling a clean tack) as a permanent regression test. Full suite: 564/564 green.

## Investigation of note: tack drill difficulty (not a regression)

Symptom: a tack attempted after ~8s of drifting at the drill's default trim never registers — the boat pins in irons at ~356° (4° shy of the crossing-commit band), speed ≈ 0, and sits there until the 60s timeout.

Root cause chain: the drill spawns close-hauled with `DEFAULT_CONTROLS` sheet at 0.5 (half-eased). Half-eased close-hauled cannot hold speed (4.9 → 2.1 kn over 8s), and below ~2 kn the boat lacks the momentum to carry the bow through the wind.

Verdict — **not an MCR-616 regression, and arguably a teaching feature**: the identical harness fails on `main` too, and `main` is *stricter* (immediate full-speed tacks succeed only at sheet=1.0 on main vs any trim on this branch). The physics retune made tacking **more** forgiving. A learner who sheets in (what Lesson 3 teaches) and commits to the turn passes; a half-trimmed dawdler stalls — which is honest sailing.

## Paper cuts (by persona)

| Paper cut | Persona | Severity | Status |
|---|---|---|---|
| A boat pinned in irons at ~0 kn mid-drill gets no live "you're in irons — bear away / relaunch" guidance until the 60s timeout gap text. R works but nothing tells you. | Nervous beginner | Medium | Deferred (product call) |
| Eased-sail luff onset reads subtle from the chase camera on a beam reach (speed clearly bleeds, cloth barely flogs until deep luff). "Ease until it luffs, then trim in" is harder to see than to feel. | Nervous beginner | Low-Medium | Deferred (tuning call) |
| Logbook HUD button renders but has no click handler — a visible dead control. | Both | Medium | Deferred (wire or remove) |
| Course card AND its reopen pill are both hidden below 900×760 viewports — the "01 · First Run" affordance vanishes entirely on small laptops (nav buttons still present, so not blocking). | Returning practicer | Low | Deferred |
| Drill retry starts the clock instantly with no briefing/countdown — you're graded before you've re-oriented. | Returning practicer | Low | Deferred |

## Decisions for a human

1. **Logbook button** — wire it to the drill logbook (`src/drills/logbook.ts` exists) or remove it until the feature ships. Options: (a) remove now, re-add with feature (cleanest); (b) open a stub panel. Recommendation: (a).
2. **In-irons mid-drill guidance** — teach the escape (coach nudge for "in irons: back the jib / bear away", or shorten timeout when speed ≈ 0 for several seconds). Changes coaching/product behavior, so a human call. Recommendation: add an `in-irons` classifier mistake + nudge; it fits the existing CoachNudge machinery.
3. **SRS engine has no consuming UI** (`src/review/srs.ts` producer-only) — confirmed intended per PROJECT.md M3 roadmap (MCR-178/181 bind later). No action.

Linear MCP was unauthorized in this session, so these were NOT filed as issues — file them per AGENTS.md residuals policy.

## Learnings

- **Headless QA of the sim is viable**: agent-browser renders the WebGL scene with live rAF (unlike the frozen preview pane — the old memory note applies only to the preview tab). Synthetic `KeyboardEvent`/`PointerEvent`/`WheelEvent` dispatch drives helm, sheets, camera orbit, and zoom.
- **Real-time drills cannot be QA'd across agent round-trips**: the 60s sim clock runs during analysis pauses. Script the whole attempt in one shell chain, or better, drive `createSimulator` + `drillEvalReducer` directly in a vitest harness (deterministic, greppable, commit-able).
- **`window.__x` does not survive `agent-browser open` navigations** — snapshot localStorage to disk before destructive storage tests.
- The sim harness pattern (scripted 60 Hz helm profile → real evaluator) is reusable for jibe/hold drill guards.

## Final Status

**READY.** 15/15 scenarios pass; zero console errors; 564/564 unit tests green; no regressions found (one comparison against `main` actively favored this branch). One regression test added (`0446b5d`). Residuals are experiential paper cuts + the dead Logbook button, listed above for Linear filing. Human verification suggested only for: real-hardware feel of helm/camera at 120 Hz, audio coach, and the live Claude tutor path (needs `VITE_TUTOR_PROVIDER=claude` + deployed `/api/tutor`).
