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
