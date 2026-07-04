export const POLAR_VIEWBOX = {
  size: 132,
  center: 66,
  radius: 52,
} as const

const POLAR_CURVE: ReadonlyArray<readonly [angleDeg: number, speedFraction: number]> = [
  [0, 0],
  [38, 0],
  [45, 0.58],
  [60, 0.82],
  [90, 1],
  [120, 0.88],
  [150, 0.58],
  [180, 0.42],
]

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

export const normalizeTwaDeg = (twaDeg: number): number => {
  const wrapped = ((((twaDeg + 180) % 360) + 360) % 360) - 180
  return Math.abs(wrapped)
}

const maxTargetSpeedKn = (twsKn: number): number => clamp(twsKn * 0.42, 0, 6.2)

const interpolateFraction = (angleDeg: number): number => {
  const angle = normalizeTwaDeg(angleDeg)
  for (let i = 1; i < POLAR_CURVE.length; i++) {
    const [a0, v0] = POLAR_CURVE[i - 1]
    const [a1, v1] = POLAR_CURVE[i]
    if (angle <= a1) {
      const t = (angle - a0) / (a1 - a0)
      return v0 + (v1 - v0) * clamp(t, 0, 1)
    }
  }
  return POLAR_CURVE[POLAR_CURVE.length - 1][1]
}

export const polarTargetSpeedKn = (twaDeg: number, twsKn: number): number =>
  maxTargetSpeedKn(twsKn) * interpolateFraction(twaDeg)

export interface PolarPoint {
  readonly x: number
  readonly y: number
}

export const polarPoint = (twaDeg: number, speedFraction: number): PolarPoint => {
  const rad = (twaDeg * Math.PI) / 180
  const r = clamp(speedFraction, 0, 1) * POLAR_VIEWBOX.radius
  return {
    x: POLAR_VIEWBOX.center + Math.sin(rad) * r,
    y: POLAR_VIEWBOX.center - Math.cos(rad) * r,
  }
}

const pathFromPoints = (points: PolarPoint[]): string =>
  points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(' ')

const targetPath = (twsKn: number): string => {
  const scale = maxTargetSpeedKn(twsKn)
  if (scale <= 0) return ''
  const points: PolarPoint[] = []
  for (let deg = -180; deg <= 180; deg += 6) {
    points.push(polarPoint(deg, polarTargetSpeedKn(deg, twsKn) / scale))
  }
  return pathFromPoints(points)
}

const noGoPath = (): string => {
  const port = polarPoint(-38, 1)
  const starboard = polarPoint(38, 1)
  return `M ${POLAR_VIEWBOX.center} ${POLAR_VIEWBOX.center} L ${port.x.toFixed(2)} ${port.y.toFixed(2)} A ${POLAR_VIEWBOX.radius} ${POLAR_VIEWBOX.radius} 0 0 1 ${starboard.x.toFixed(2)} ${starboard.y.toFixed(2)} Z`
}

export interface PolarOverlayInput {
  readonly twaDeg: number
  readonly twsKn: number
  readonly speedKn: number
}

export interface PolarOverlayModel {
  readonly targetPathD: string
  readonly noGoPathD: string
  readonly livePoint: PolarPoint
  readonly targetSpeedKn: number
  readonly efficiencyPct: number
  readonly absTwaDeg: number
  readonly speedKn: number
}

export const createPolarOverlayModel = ({ twaDeg, twsKn, speedKn }: PolarOverlayInput): PolarOverlayModel => {
  const scale = maxTargetSpeedKn(twsKn)
  const targetSpeedKn = polarTargetSpeedKn(twaDeg, twsKn)
  const efficiencyPct = targetSpeedKn > 0 ? clamp((speedKn / targetSpeedKn) * 100, 0, 199) : 0

  return {
    targetPathD: targetPath(twsKn),
    noGoPathD: noGoPath(),
    livePoint: polarPoint(twaDeg, scale > 0 ? speedKn / scale : 0),
    targetSpeedKn,
    efficiencyPct,
    absTwaDeg: normalizeTwaDeg(twaDeg),
    speedKn,
  }
}
