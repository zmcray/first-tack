export interface Vec2 {
  readonly x: number
  readonly y: number
}

export const vec = (x: number, y: number): Vec2 => ({ x, y })
export const ZERO: Vec2 = vec(0, 0)

export const add = (a: Vec2, b: Vec2): Vec2 => vec(a.x + b.x, a.y + b.y)
export const sub = (a: Vec2, b: Vec2): Vec2 => vec(a.x - b.x, a.y - b.y)
export const scale = (a: Vec2, s: number): Vec2 => vec(a.x * s, a.y * s)
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y
export const len = (a: Vec2): number => Math.hypot(a.x, a.y)

/** Rotate 90 degrees counter-clockwise in (x, y) component order. */
export const perp = (a: Vec2): Vec2 => vec(-a.y, a.x)

export const clamp = (value: number, min: number, max: number): number =>
  value < min ? min : value > max ? max : value

/** Wrap an angle to (-PI, PI]. */
export const wrapAngle = (a: number): number => {
  let w = a % (2 * Math.PI)
  if (w <= -Math.PI) w += 2 * Math.PI
  if (w > Math.PI) w -= 2 * Math.PI
  return w
}

export const DEG = Math.PI / 180
export const toDeg = (rad: number): number => rad / DEG
export const toRad = (deg: number): number => deg * DEG

const MS_PER_KNOT = 0.514444
export const msToKnots = (ms: number): number => ms / MS_PER_KNOT
export const knotsToMs = (kn: number): number => kn * MS_PER_KNOT
