/**
 * "Have we shown the controls tour yet?" — a single persisted flag so a returning
 * sailor isn't taught the keys again every load. Mirrors the lessons/drills
 * persistence house style: an INJECTABLE storage adapter behind a `typeof window`
 * guard, and every call SSR/quota/corruption-safe — it never throws, so a wedged
 * localStorage just degrades to "treat as unseen" rather than breaking Free Sail.
 */

const STORAGE_KEY = 'first-tack:onboarding:v1'
const SEEN = 'seen'

/** The slice of the Web Storage API this module uses. A Map-backed fake in tests. */
export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface OnboardingEnv {
  storage?: StorageLike
}

/**
 * Resolve the storage adapter: an injected one, else `window.localStorage` only
 * when a real `window` exists (SSR-safe). Returns null when neither is available.
 */
function resolveStorage(env?: OnboardingEnv): StorageLike | null {
  if (env?.storage) return env.storage
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  return null
}

/**
 * Whether the controls tour has run to completion before. Defaults to `false`
 * (show the tour) when there is no storage or the read throws — a first-timer and
 * a broken-storage sailor both simply get taught, which is the safe failure mode.
 */
export function hasSeenOnboarding(env?: OnboardingEnv): boolean {
  const storage = resolveStorage(env)
  if (!storage) return false
  try {
    return storage.getItem(STORAGE_KEY) === SEEN
  } catch {
    return false
  }
}

/** Record that the tour has been seen. Swallows a throwing write (quota / SSR). */
export function markOnboardingSeen(env?: OnboardingEnv): void {
  const storage = resolveStorage(env)
  if (!storage) return
  try {
    storage.setItem(STORAGE_KEY, SEEN)
  } catch {
    // A failed write just means the tour shows again next load — not fatal.
  }
}
