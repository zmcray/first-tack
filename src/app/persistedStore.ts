/**
 * Shared persisted-store machinery (MCR-467) — the ONE home for the localStorage
 * IO pattern that lessons/progress.ts, drills/results.ts, review/store.ts and
 * onboarding/storage.ts previously each carried a copy of. Each store module
 * keeps what is genuinely its own — key, schema version, envelope check,
 * reducer — and delegates the mechanics here:
 *
 *   - injectable storage adapter + clock (node-testable WITHOUT jsdom),
 *   - SSR-safe lazy `window.localStorage` resolution (no module-top-level touch),
 *   - the load ladder: absent key → empty; corrupt JSON → backup + empty;
 *     version mismatch → `migrate` seam, else backup + empty; malformed
 *     envelope → backup + empty; then an optional `sanitize` pass that drops
 *     individually corrupt inner records (MCR-465) instead of nuking the store,
 *   - backup-before-discard under `<key>:backup:<now>`,
 *   - a never-throw save that signals via `{ ok }`.
 */

/** The slice of the Web Storage API the stores use. A Map-backed fake in tests. */
export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem?(key: string): void
  /** Optional enumeration (real localStorage has these); enables backup pruning. */
  key?(index: number): string | null
  readonly length?: number
}

/** Quota hygiene (MCR-240 follow-up): keep only the newest N backup payloads per key. */
const MAX_BACKUPS = 3

/**
 * Injected environment. Defaults: `window.localStorage` (guarded by a
 * `typeof window` check) and `Date.now`. Tests pass a fake storage + fixed clock.
 */
export interface PersistedStoreEnv {
  storage?: StorageLike
  now?: () => number
}

/**
 * Resolve the storage adapter. Prefers an injected one; otherwise lazily reaches
 * for `window.localStorage` only when a real `window` exists (SSR-safe). Returns
 * `null` when neither is available — callers degrade, never throw.
 */
export function resolveStorage(env?: PersistedStoreEnv): StorageLike | null {
  if (env?.storage) return env.storage
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  return null
}

export function resolveNow(env?: PersistedStoreEnv): () => number {
  return env?.now ?? Date.now
}

export interface PersistedStoreConfig<T> {
  /** The full storage key (already namespaced, e.g. `first-tack:progress:<courseId>`). */
  readonly key: string
  /** Current persisted schema version; a mismatched payload goes through `migrate`. */
  readonly version: number
  /** The fresh value returned whenever nothing usable can be loaded. */
  empty(): T
  /**
   * Structural guard for a same-schema-version ENVELOPE (courseId, top-level
   * container is an object, …). A failing payload is backed up and discarded.
   */
  isWellFormed(parsed: unknown): boolean
  /**
   * Optional deep-validation pass (MCR-465): drop individually malformed inner
   * records from an accepted envelope so one corrupt record can't crash a
   * reducer later — without discarding the healthy rest of the store.
   */
  sanitize?(value: T): T
  /**
   * Optional migration seam for a non-current `version`. Return the migrated
   * value, or `null` when unmigratable — the caller backs up the raw payload
   * and starts fresh (never a silent discard).
   */
  migrate?(raw: unknown, fromVersion: number): T | null
}

export interface PersistedStore<T> {
  load(): T
  save(value: T): { ok: boolean }
}

/**
 * Build a store bound to one key + schema version. `load` always returns a
 * usable value and NEVER throws; `save` is SSR/quota-safe and signals via the
 * return value.
 */
export function createPersistedStore<T>(config: PersistedStoreConfig<T>, env?: PersistedStoreEnv): PersistedStore<T> {
  const load = (): T => {
    const storage = resolveStorage(env)
    if (!storage) return config.empty()
    const now = resolveNow(env)

    /** Drop all but the newest MAX_BACKUPS backup keys. Needs an enumerable storage. */
    const pruneBackups = (): void => {
      if (typeof storage.length !== 'number' || typeof storage.key !== 'function' || !storage.removeItem) return
      const prefix = `${config.key}:backup:`
      try {
        const keys: string[] = []
        for (let i = 0; i < storage.length; i++) {
          const k = storage.key(i)
          if (k?.startsWith(prefix)) keys.push(k)
        }
        keys
          .sort((a, b) => Number(a.slice(prefix.length)) - Number(b.slice(prefix.length)))
          .slice(0, Math.max(0, keys.length - MAX_BACKUPS))
          .forEach((k) => storage.removeItem?.(k))
      } catch {
        // Backup pruning is quota hygiene only; a broken storage must not make load throw.
      }
    }

    /** Persist the raw payload under a timestamped backup key before discarding it. */
    const backup = (raw: string): void => {
      try {
        storage.setItem(`${config.key}:backup:${now()}`, raw)
        pruneBackups()
      } catch {
        // A failed backup write (e.g. quota) must not throw out of a load.
      }
    }

    let raw: string | null
    try {
      raw = storage.getItem(config.key)
    } catch {
      return config.empty()
    }
    if (raw === null) return config.empty()

    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      // Corrupt payload — preserve it, then start fresh.
      backup(raw)
      return config.empty()
    }

    const version =
      typeof parsed === 'object' && parsed !== null && 'version' in parsed
        ? (parsed as { version: unknown }).version
        : undefined

    if (version !== config.version) {
      // Unknown / stale schema version: try migration, else back up + start fresh.
      const migrated = config.migrate?.(parsed, typeof version === 'number' ? version : -1) ?? null
      if (migrated) return migrated
      backup(raw)
      return config.empty()
    }

    // Same schema version, but still untrusted: a structurally corrupt envelope
    // must not reach the reducer. Back up + reset on any mismatch.
    if (!config.isWellFormed(parsed)) {
      backup(raw)
      return config.empty()
    }

    const value = parsed as T
    return config.sanitize ? config.sanitize(value) : value
  }

  const save = (value: T): { ok: boolean } => {
    const storage = resolveStorage(env)
    if (!storage) return { ok: false }
    try {
      storage.setItem(config.key, JSON.stringify(value))
      return { ok: true }
    } catch {
      return { ok: false }
    }
  }

  return { load, save }
}
