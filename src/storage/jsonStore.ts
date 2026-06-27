export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export type JsonLoadResult =
  | { readonly status: 'absent' }
  | { readonly status: 'corrupt'; readonly raw: string }
  | { readonly status: 'ok'; readonly value: unknown; readonly raw: string }

export interface JsonStoreEnv {
  readonly storage?: StorageLike
  readonly now?: () => number
}

export const resolveStorage = (storage?: StorageLike): StorageLike | null => {
  if (storage) return storage
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage
  return null
}

export const resolveNow = (now?: () => number): (() => number) => now ?? Date.now

export function loadJson(storage: StorageLike | null, key: string): JsonLoadResult {
  if (!storage) return { status: 'absent' }

  let raw: string | null
  try {
    raw = storage.getItem(key)
  } catch {
    return { status: 'absent' }
  }
  if (raw === null) return { status: 'absent' }

  try {
    return { status: 'ok', value: JSON.parse(raw), raw }
  } catch {
    return { status: 'corrupt', raw }
  }
}

export function backupRaw(storage: StorageLike, baseKey: string, raw: string, at: number): void {
  try {
    storage.setItem(`${baseKey}:backup:${at}`, raw)
  } catch {
    // A failed backup write (e.g. quota) must not throw out of a load.
  }
}

export function saveJson(storage: StorageLike | null, key: string, value: unknown): { ok: boolean } {
  if (!storage) return { ok: false }
  try {
    storage.setItem(key, JSON.stringify(value))
    return { ok: true }
  } catch {
    return { ok: false }
  }
}
