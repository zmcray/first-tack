/** Convert a smoothing fraction tuned at 60 Hz into its frame-rate-independent
 * equivalent. Long resume frames cap at 100 ms so visuals never teleport. */
export const frameLerpFactor = (perFrameAt60Hz: number, dtSeconds: number): number => {
  if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return 0
  const frameFraction = Math.min(1, Math.max(0, perFrameAt60Hz))
  return 1 - Math.pow(1 - frameFraction, Math.min(dtSeconds, 0.1) * 60)
}
