import { BufferAttribute, BufferGeometry } from 'three'
import { lerp3, type P3 } from './geometry'

/**
 * A wind-filled triangular sail with camber (draft) so it reads as curved
 * canvas, not a flat plane. Corners are tack (foot/luff), head (apex), clew
 * (foot/leech). The surface is a grid lofted between the luff (tack->head) and
 * the leech (clew->head); each interior point bulges to leeward (local +X *
 * bulgeSign) by a parabolic chord profile that tapers to zero at the luff,
 * leech, and apex. Camber is baked in local space, so it rides the boom pivot.
 */
export const curvedSail = (
  tack: P3,
  head: P3,
  clew: P3,
  segments: number,
  camberMax: number,
  bulgeSign: number,
  roachMax = 0,
): BufferGeometry => {
  const grid: P3[][] = []
  for (let i = 0; i <= segments; i++) {
    const s = i / segments // 0 at the foot, 1 at the head
    const luffPt = lerp3(tack, head, s)
    // Roach: bow the leech aft (away from the straight clew->head line) with a
    // profile that peaks in the upper third and vanishes at clew and head, the
    // way a real mainsail's battened leech curves out past the rhumb line.
    const leechBase = lerp3(clew, head, s)
    const footDir: P3 = [clew[0] - tack[0], clew[1] - tack[1], clew[2] - tack[2]]
    const footLen = Math.hypot(footDir[0], footDir[1], footDir[2]) || 1
    const roach = roachMax * Math.sin(Math.PI * s) * (0.6 + 0.4 * s) // upper-biased
    const leechPt: P3 = [
      leechBase[0] + (footDir[0] / footLen) * roach,
      leechBase[1] + (footDir[1] / footLen) * roach,
      leechBase[2] + (footDir[2] / footLen) * roach,
    ]
    const row: P3[] = []
    for (let j = 0; j <= segments; j++) {
      const c = j / segments // 0 at the luff, 1 at the leech
      const p = lerp3(luffPt, leechPt, c)
      // Parabolic draft, max mid-chord, easing off toward the head.
      const draft = camberMax * (4 * c * (1 - c)) * (1 - s * 0.4)
      row.push([p[0] + bulgeSign * draft, p[1], p[2]])
    }
    grid.push(row)
  }

  const positions: number[] = []
  const uvs: number[] = []
  const uv = (i: number, j: number): [number, number] => [j / segments, i / segments]
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < segments; j++) {
      const a = grid[i][j]
      const b = grid[i][j + 1]
      const c = grid[i + 1][j]
      const d = grid[i + 1][j + 1]
      positions.push(...a, ...b, ...c, ...b, ...d, ...c)
      uvs.push(...uv(i, j), ...uv(i, j + 1), ...uv(i + 1, j), ...uv(i, j + 1), ...uv(i + 1, j + 1), ...uv(i + 1, j))
    }
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
  geo.computeVertexNormals()
  return geo
}
