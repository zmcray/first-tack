import type { DrillResult } from '../drills/schema'
import { mistakeIncidentId, type Mistake } from './classifier'
import { candidateFromCheckpointMiss, candidateFromDrillResult, type CheckpointMiss } from './mapping'
import { simCardKey } from './schema'
import { loadReviewCards, reviewStoreReducer, saveReviewCards, type ReviewEnv, type ReviewInput } from './store'

/**
 * The single thin seam each mistake source feeds through (MCR-176). Maps an input to a
 * candidate (pure), then load → reduce → save. Fire-and-forget: returns `{ok}`, never throws,
 * so a degraded/full/SSR store never breaks sailing or lessons. Dedup is delegated to the
 * store's incident-`id` skip, so a StrictMode remount / double submit / reload-replay is
 * idempotent across all three sources, while a genuinely new incident increments.
 */
export interface ReviewFeed {
  recordCheckpointMiss(miss: CheckpointMiss): { ok: boolean }
  recordDrillResult(result: DrillResult): { ok: boolean }
  recordSimMistake(mistake: Mistake): { ok: boolean }
}

export interface ReviewFeedOptions {
  readonly courseId: string
  readonly env?: ReviewEnv
}

export function createReviewFeed({ courseId, env }: ReviewFeedOptions): ReviewFeed {
  const now = env?.now ?? Date.now

  // The whole map → load → reduce → save pipeline is guarded (MCR-465):
  // `recordSimMistake` runs inside the sim's frame loop (onStep → tick →
  // frame()), so an unexpected throw here would land before rAF re-arms and
  // permanently freeze the sim. Degrade to { ok: false } instead.
  const apply = (toInput: () => ReviewInput | null): { ok: boolean } => {
    try {
      const input = toInput()
      if (!input) return { ok: true } // nothing to record (e.g. a passed drill)
      const state = loadReviewCards(courseId, env)
      const next = reviewStoreReducer(state, { type: 'recordMistake', input })
      if (next === state) return { ok: true } // idempotent no-op — nothing to persist
      return saveReviewCards(next, env)
    } catch {
      return { ok: false }
    }
  }

  return {
    recordCheckpointMiss: (miss) => apply(() => candidateFromCheckpointMiss(miss)),
    recordDrillResult: (result) => apply(() => candidateFromDrillResult(result)),
    recordSimMistake: (mistake) =>
      apply(() => ({
        cardKey: simCardKey(mistake.kind),
        source: { kind: 'sim', mistakeKind: mistake.kind },
        incident: { id: mistakeIncidentId(mistake), at: now() },
      })),
  }
}
