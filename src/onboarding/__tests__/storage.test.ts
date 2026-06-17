import { describe, expect, it } from 'vitest'
import { hasSeenOnboarding, markOnboardingSeen, type StorageLike } from '../storage'

/** A Map-backed fake of the slice of Web Storage the module uses. */
function fakeStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  }
}

/** Storage whose every method throws — stands in for SSR / quota / privacy lockout. */
const throwingStorage: StorageLike = {
  getItem: () => {
    throw new Error('blocked')
  },
  setItem: () => {
    throw new Error('quota')
  },
}

describe('onboarding persistence', () => {
  it('treats a fresh sailor as unseen (shows the tour)', () => {
    expect(hasSeenOnboarding({ storage: fakeStorage() })).toBe(false)
  })

  it('remembers the tour once marked seen', () => {
    const storage = fakeStorage()
    markOnboardingSeen({ storage })
    expect(hasSeenOnboarding({ storage })).toBe(true)
  })

  it('persists under a versioned key (so a future tour rev can reset it)', () => {
    const storage = fakeStorage()
    markOnboardingSeen({ storage })
    expect([...storage.map.keys()]).toContain('first-tack:onboarding:v1')
  })

  it('degrades to "unseen" and never throws when storage is broken', () => {
    expect(() => markOnboardingSeen({ storage: throwingStorage })).not.toThrow()
    expect(hasSeenOnboarding({ storage: throwingStorage })).toBe(false)
  })
})
