# Concepts

Shared domain vocabulary for this project — entities, named processes, and status concepts with project-specific meaning. Seeded with core domain vocabulary, then extended as implementation learnings surface sharper distinctions.

## Sailing State and Feedback

### True Wind
The ambient wind over the water, independent of the boat's own motion, used to name the boat's point of sail.

### Apparent Wind
The wind experienced on the moving boat, produced by combining True Wind with the boat's velocity and used to determine sail flow and physical windward/leeward sides.

### Sail Flow State
The per-sail continuous diagnosis of leading-edge luff, attached flow, and high-angle separation that both produces force and drives learner-facing feedback.

### Telltale
A side-specific yarn on a particular sail that reports Sail Flow State: windward disturbance indicates under-trim, leeward disturbance indicates separation or over-trim, and disturbance on both sides indicates deep luff.

### Helm State
The evolving rudder position and motion commanded by the sailor, distinct from the hydrodynamic rudder force it produces and from the boat's steady sail-balance trim.

## The Rendered World

### Wave Field
The analytic sea surface — a directional spectrum summed at world coordinates — that the water is drawn from and that the hull floats on.

Because it is anchored in world space rather than to the camera or the boat, the sea does not travel with the viewer. The same field is evaluated twice, once on the GPU to displace the surface and once on the CPU to pose the hull; those two evaluations must agree, or the boat swims through the water it is supposed to be sitting in.

### Hull Wash
The water the hull is actively pushing: bow wave, the froth band along the topsides, and the quarter wave. Boat-anchored, because these are *forced* waves — held in place by the hull making them, turning with the boat, and gone the instant it stops.

### Wake
The disturbed water the hull leaves behind. World-anchored, because these are *free* waves — laid down on the sea and abandoned there, so a turning boat sails away from its own wake rather than dragging it around.

Confusing the anchoring of Wake and Hull Wash is the classic failure: a wake that swings with the bow, or a bow wave that trails astern through a tack.

### Capture Preset
A named camera pose used to render a reproducible review frame of the scene, so that a change in how the world looks can be compared like any other artefact.

Poses are expressed in the boat's own frame, which is what keeps a preset framing the boat wherever it has sailed to — and is also its sharpest edge: a preset cannot follow anything anchored to the world instead of the boat. When the sun moves, every preset aimed at the sun must be moved by the same amount, or it will frame empty sea and read as the feature having disappeared.

## Flagged ambiguities

- "wake" had been used loosely for everything the boat does to the water — Hull Wash and Wake are distinct, and the distinction is which frame each is anchored in.
