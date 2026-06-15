import { describe, expect, it } from 'vitest'
import { parseView, viewToSearch } from '../modeParam'

describe('modeParam', () => {
  it('parses ?view=lessons to lessons', () => {
    expect(parseView('?view=lessons')).toBe('lessons')
  })

  it('defaults to free-sail for absent or garbage params', () => {
    expect(parseView('')).toBe('free-sail')
    expect(parseView('?view=wat')).toBe('free-sail')
    expect(parseView('?gallery')).toBe('free-sail')
  })

  it('round-trips', () => {
    expect(parseView(viewToSearch('lessons'))).toBe('lessons')
    expect(parseView(viewToSearch('free-sail'))).toBe('free-sail')
    expect(viewToSearch('free-sail')).toBe('')
  })
})
