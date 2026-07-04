import { describe, expect, it } from 'vitest'
import type { PointOfSail } from '../sim'
import { POINT_OF_SAIL_CHOICES, POINT_OF_SAIL_LABELS, pointOfSailLabel, pointOfSailLabelForId } from '../pointOfSailLabels'

describe('point-of-sail labels', () => {
  it('keeps one label source for every sim band', () => {
    const bands: readonly PointOfSail[] = [
      'no-go',
      'close-hauled',
      'close-reach',
      'beam-reach',
      'broad-reach',
      'run',
    ]

    expect(POINT_OF_SAIL_CHOICES.map((c) => c.id)).toEqual(bands)
    for (const band of bands) {
      expect(pointOfSailLabel(band)).toBe(POINT_OF_SAIL_LABELS[band])
      expect(pointOfSailLabelForId(band)).toBe(POINT_OF_SAIL_LABELS[band])
      expect(POINT_OF_SAIL_CHOICES.find((c) => c.id === band)?.label).toBe(POINT_OF_SAIL_LABELS[band])
    }
  })

  it('returns undefined for unknown ids so callers can preserve their fallback', () => {
    expect(pointOfSailLabelForId('legacy-band')).toBeUndefined()
  })
})
