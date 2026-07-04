# Sail Visual State Pattern

- **Drive sail shape from the same sim frame as the boat pose.** Boom and jib rotation still come from `SimFrame.rig`; visual fill should also respect the frame's luffing truth. If the sim says the sails are luffing, flatten the camber even when the boom is far off centerline.
- **Keep powered-frame regressions executable.** The MCR-234 visual complaint was concrete (`HDG 083`, west wind, healthy speed), so the render test encodes that point of sail and asserts the sails stay filled. That keeps a stale screenshot bug from turning into a subjective future check.
- **Use HUD safe zones at breakpoints.** The free-sail overlay has fixed corner controls plus a bottom-center instrument cluster. When the viewport gets constrained, yield optional panels and lift bottom-right controls instead of letting pointer-enabled controls overlap display-only gauges.
