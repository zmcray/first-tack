# Boat Model Sources

## `first-tack-sloop.gltf`

First-party GLTF source asset created for MCR-185. No third-party model or CC attribution is required.

This source file is the separability pass output: it exposes the stable `BoatRig` contract nodes `hull`, `mast`, `mastheadMount`, `boom`, `jib`, and `rudder`, with optional `mainsail`, `jibSail`, and `tiller` children. The boom, jib, and rudder nodes are pivots so the renderer can animate sail trim and steering without knowing how the model was authored.

The file is intentionally lightweight but includes simple first-party meshes for the hull, deck, spars, sails, keel, rudder, and tiller. A later visual-art pass can replace those meshes with higher-fidelity geometry as long as these node names and pivot locations remain intact.
