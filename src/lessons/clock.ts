/**
 * Wall-clock seam — the single place lesson UI reads real time. Keeping
 * `Date.now()` out of render-defined event handlers satisfies the
 * `react-hooks/purity` rule, and centralizing it mirrors the injectable clock
 * in progress.ts (one thing to stub if a test ever needs deterministic time).
 */
export const now = (): number => Date.now()
