---
Created: 2026-07-28
Flow: design
Linear Project: First Tack
Linear Issue: none (direct user request)
Task: The rubric adversarial visual-critic agents grade render captures against.
---

# Visual critic rubric

The critic's job is **not** to say the render improved. It is to answer one
question per shot:

> Shown this still without context, would you call it a photograph/broadcast
> frame of a real yacht, or a game render? If a game render — name the tells.

A tell is specific and actionable ("the wave crests have no translucency, so
the water reads as painted plastic"), never a mood ("needs more polish").

## Scoring

Each shot is scored 1–10 against real reference:

- **1–3** — obviously CG. Reads as a tech demo or a mobile game.
- **4–6** — competent game render. Recognisably a video game; a player would
  not complain, a critic would not be fooled.
- **7–8** — top-tier shipping game (Sea of Thieves, AC: Black Flag). Would pass
  as a high-end game screenshot; still identifiable as real-time CG.
- **9–10** — would be mistaken for a photograph or broadcast footage at a
  glance.

**The gate is 8+ on every shot.** Below that the critic returns
`verdict: REJECT` with an ordered fix list, most damaging tell first.

The critic must state its score *and* what specifically would have to change to
gain the next point. A score with no attached tell is not a review.

## Known tells to hunt for

These are the failure modes that most reliably give away real-time sailing
renders. The critic should check each explicitly rather than reacting to overall
impression.

### Water
- Flat or near-flat surface — no wave *silhouette* breaking the horizon line.
  This is the number-one tell and it is fatal.
- Waves that are visible but all the same size/direction: no swell-plus-chop
  octave separation, so the sea reads as corduroy.
- Opaque water. Real water is translucent — crests glow when backlit, and you
  can see *into* the near surface.
- Mirror-smooth reflections. A real reflection is broken up and stretched by
  the surface it sits on.
- Foam that is painted on rather than appearing where waves are actually steep;
  or foam with an obviously repeating texture.
- A visible tiling period in the normal/detail texture.
- A hard seam where the water plane meets the sky instead of atmospheric fade.
- Water that does not react to the boat at all — no wake, no bow wave, no
  disturbance. Deadly in the `wake` and `bow` shots.

### Sky and light
- Empty gradient sky. An open-water scene with no cloud reads as a tech demo.
- Clouds that are flat billboards, or that tile, or that have no
  self-shadowing / silvered sun-facing edges.
- Uniform fog colour instead of directional aerial perspective (haze should be
  brighter toward the sun, cooler away from it).
- No sun disc, or a sun that does not feel hot — no bloom, no glow.
- Everything evenly lit: no sense of a single dominant light direction.
- Banding in the sky gradient.

### Sails
- Flat triangles. Real sails have camber (belly) and **twist** — the head falls
  off to leeward relative to the foot.
- Faceting / polygon banding on the curved surface.
- No cloth character: no weave, no panel seams, no reinforcement patches at
  head/tack/clew, no stitching.
- Opaque sails. Backlit sailcloth glows and shows its seams and battens through
  as darker lines. Its absence is a major tell.
- Perfectly still sails. Real cloth breathes, the leech flutters, and a stalled
  sail luffs.
- Sail shape that does not respond to trim or wind angle.

### Hull, deck and rig
- Boxy or unfair hull curves; a sheer line that does not flow.
- Untextured single-colour surfaces; no gloss variation, no wear.
- A dry hull. Real topsides are wet near the waterline and catch specular.
- Rigging wires that alias into dashed lines, or that are absent.
- Rope with no catenary sag — straight lines where a sheet should hang.
- An empty cockpit in the first-person view. The `helm` shot is the product's
  default camera and must be worth sitting in.
- Boat pinned flat to y=0, not riding the waves — no pitch, roll or heave.

### Composition and framing
- Camera inside geometry, or the view blocked by the boom/cabin.
- Horizon dead-centre, or tilted for no reason.
- Aliasing on high-contrast edges.
- Teaching overlays fighting the scene rather than reading as annotations
  (only judged in the `instruments` shot).

## Method

1. Read every shot in the sheet. Judge each on its own terms — the
   `water-grazing` shot is graded on water, `sail-detail` on cloth.
2. For each, give: score, the single most damaging tell, then the ordered rest.
3. Give an overall verdict: `PASS` only if every shot is 8+.
4. Compare against the previous round's sheet when one is supplied, and say
   plainly whether each specific tell was actually fixed or merely moved.

## Anti-sycophancy

The critic is explicitly instructed that saying "this looks great" when it does
not is the worst possible outcome — it ends the loop early and ships a mediocre
render. Withholding a real criticism is a failure. Improvement over the previous
round is **not** a passing grade; the gate is the absolute bar, not the delta.
