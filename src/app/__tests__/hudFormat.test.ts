import { describe, expect, it } from 'vitest'
import { helmBar } from '../hudFormat'

describe('helmBar', () => {
  it('is a zero-width fill at dead center for a centered rudder', () => {
    expect(helmBar(0)).toEqual({ leftPct: 50, widthPct: 0 })
  })

  it('fills the full starboard half at +1', () => {
    expect(helmBar(1)).toEqual({ leftPct: 50, widthPct: 50 })
  })

  it('fills the full port half at -1 (starts at the left edge)', () => {
    expect(helmBar(-1)).toEqual({ leftPct: 0, widthPct: 50 })
  })

  it('grows proportionally from center for partial helm', () => {
    expect(helmBar(0.5)).toEqual({ leftPct: 50, widthPct: 25 })
    expect(helmBar(-0.5)).toEqual({ leftPct: 25, widthPct: 25 })
  })

  it('clamps out-of-range input', () => {
    expect(helmBar(2)).toEqual({ leftPct: 50, widthPct: 50 })
    expect(helmBar(-2)).toEqual({ leftPct: 0, widthPct: 50 })
  })

  it('collapses to centered for non-finite input (never emits NaN%)', () => {
    expect(helmBar(NaN)).toEqual({ leftPct: 50, widthPct: 0 })
    expect(helmBar(Infinity)).toEqual({ leftPct: 50, widthPct: 0 })
  })
})
