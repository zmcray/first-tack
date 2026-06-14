import { BufferAttribute, BufferGeometry, Points, PointsMaterial, type Scene } from 'three'
import { windFromToThreeYaw } from '../frameAdapter'
import { RENDER_PARAMS } from '../renderParams'
import type { WindCue } from '../windViz'

/**
 * Wrap a particle's local downwind coordinate back into [-R, R) once it drifts
 * past the field edge, so a fixed pool of motes flows forever. Pure (no Three,
 * no allocation) and unit-tested ... the only arithmetic in the per-frame loop.
 */
export const wrapParticleZ = (z: number, fieldRadiusM: number): number => {
  const span = 2 * fieldRadiusM
  if (span <= 0) return z // degenerate field: don't divide by zero into NaN
  return ((((z + fieldRadiusM) % span) + span) % span) - fieldRadiusM
}

/**
 * Deterministic pseudo-random in [0, 1) from an integer seed (GLSL-style sin
 * hash). Used ONLY to scatter the initial field, so the layout is reproducible
 * in tests and the construction needs no Math.random.
 */
const hash01 = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

/**
 * Drifting wind-field particles: one pooled Points system (a single draw call)
 * that conveys wind flow and speed. Local positions live in one Float32Array
 * seeded once and mutated in place each frame ... the per-frame path allocates
 * nothing, matching the zero-alloc render loop.
 *
 * Direction is carried by the object's own yaw (windFromToThreeYaw), not by the
 * per-particle math: the cloud is rotated so local +Z is downwind, particles
 * drift +Z by windSpeed*dt, and wrapParticleZ recycles them at the upwind edge.
 * The cloud recenters on the boat each frame so the field reads as everywhere.
 *
 * GPU ownership: a Points object is NOT an instanceof Mesh, so scene.ts's
 * dispose traverse would skip it ... this cue's explicit dispose() is what frees
 * its geometry + material on StrictMode remount / context-restore.
 */
export const createWindParticlesCue = (scene: Scene): WindCue => {
  const P = RENDER_PARAMS.windViz.particles
  const R = P.fieldRadiusM

  const positions = new Float32Array(P.count * 3)
  for (let i = 0; i < P.count; i++) {
    positions[i * 3 + 0] = (hash01(i * 3) * 2 - 1) * R
    positions[i * 3 + 1] = hash01(i * 3 + 1) * P.heightM
    positions[i * 3 + 2] = (hash01(i * 3 + 2) * 2 - 1) * R
  }

  const geo = new BufferGeometry()
  const attr = new BufferAttribute(positions, 3)
  geo.setAttribute('position', attr)

  const mat = new PointsMaterial({
    color: P.color,
    size: P.sizeM,
    sizeAttenuation: true,
    transparent: true,
    opacity: P.opacity,
    depthWrite: false, // motes blend over the scene, they don't occlude it
  })

  const points = new Points(geo, mat)
  points.name = 'wind-particles'
  points.frustumCulled = false // recentered on the boat; bounding sphere is stale
  scene.add(points)

  return {
    layer: 'particles',
    setVisible(on) {
      points.visible = on
    },
    update(dt, _frame, env, boatPos) {
      const deltaZ = env.windSpeedMs * P.speedScale * dt
      // Guard the advance: a non-finite drift (a bad/NaN env from a future gust
      // model) would write NaN into the buffer, and NaN + anything stays NaN, so
      // one bad frame would poison the pool permanently. Skip the advance instead.
      if (Number.isFinite(deltaZ)) {
        for (let i = 0; i < P.count; i++) {
          const zi = i * 3 + 2
          positions[zi] = wrapParticleZ(positions[zi] + deltaZ, R)
        }
        attr.needsUpdate = true
      }
      points.position.set(boatPos.x, 0, boatPos.z)
      points.rotation.y = windFromToThreeYaw(env.windFromRad)
    },
    dispose() {
      points.removeFromParent()
      geo.dispose()
      mat.dispose()
    },
  }
}
