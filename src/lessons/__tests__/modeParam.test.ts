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

  it('parses ?view=drills to drills', () => {
    expect(parseView('?view=drills')).toBe('drills')
    expect(viewToSearch('drills')).toBe('?view=drills')
  })

  it('round-trips', () => {
    expect(parseView(viewToSearch('lessons'))).toBe('lessons')
    expect(parseView(viewToSearch('drills'))).toBe('drills')
    expect(parseView(viewToSearch('free-sail'))).toBe('free-sail')
    expect(viewToSearch('free-sail')).toBe('')
  })
})
