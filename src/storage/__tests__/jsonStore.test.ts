import { describe, expect, it } from 'vitest'
import { backupRaw, loadJson, saveJson, type StorageLike } from '../jsonStore'

class MapStorage implements StorageLike {
  readonly data = new Map<string, string>()
  getItem(key: string): string | null {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value)
  }
  removeItem(key: string): void {
    this.data.delete(key)
  }
}

class ThrowingStorage implements StorageLike {
  getItem(): string | null {
    throw new Error('get failed')
  }
  setItem(): void {
    throw new Error('set failed')
  }
  removeItem(): void {
    throw new Error('remove failed')
  }
}

describe('jsonStore helpers', () => {
  it('loadJson returns absent when there is no storage or no item', () => {
    expect(loadJson(null, 'key')).toEqual({ status: 'absent' })
    expect(loadJson(new MapStorage(), 'key')).toEqual({ status: 'absent' })
  })

  it('loadJson degrades to absent when storage.getItem throws', () => {
    expect(loadJson(new ThrowingStorage(), 'key')).toEqual({ status: 'absent' })
  })

  it('loadJson returns parsed JSON plus raw payload', () => {
    const storage = new MapStorage()
    storage.setItem('key', JSON.stringify({ ok: true }))

    expect(loadJson(storage, 'key')).toEqual({ status: 'ok', value: { ok: true }, raw: '{"ok":true}' })
  })

  it('loadJson reports corrupt JSON with the raw payload intact', () => {
    const storage = new MapStorage()
    storage.setItem('key', '{')

    expect(loadJson(storage, 'key')).toEqual({ status: 'corrupt', raw: '{' })
  })

  it('backupRaw writes timestamped backups and swallows quota errors', () => {
    const storage = new MapStorage()

    backupRaw(storage, 'base', 'raw', 42)
    backupRaw(new ThrowingStorage(), 'base', 'raw', 42)

    expect(storage.getItem('base:backup:42')).toBe('raw')
  })

  it('saveJson returns ok flags instead of throwing', () => {
    const storage = new MapStorage()

    expect(saveJson(storage, 'key', { ok: true })).toEqual({ ok: true })
    expect(storage.getItem('key')).toBe('{"ok":true}')
    expect(saveJson(null, 'key', { ok: true })).toEqual({ ok: false })
    expect(saveJson(new ThrowingStorage(), 'key', { ok: true })).toEqual({ ok: false })
  })
})
