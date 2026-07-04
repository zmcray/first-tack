import type { PointOfSail } from './sim'

export const POINT_OF_SAIL_LABELS: Record<PointOfSail, string> = {
  'no-go': 'No-go zone',
  'close-hauled': 'Close-hauled',
  'close-reach': 'Close reach',
  'beam-reach': 'Beam reach',
  'broad-reach': 'Broad reach',
  run: 'Running',
}

export const POINT_OF_SAIL_CHOICES: ReadonlyArray<{ id: PointOfSail; label: string }> = [
  { id: 'no-go', label: POINT_OF_SAIL_LABELS['no-go'] },
  { id: 'close-hauled', label: POINT_OF_SAIL_LABELS['close-hauled'] },
  { id: 'close-reach', label: POINT_OF_SAIL_LABELS['close-reach'] },
  { id: 'beam-reach', label: POINT_OF_SAIL_LABELS['beam-reach'] },
  { id: 'broad-reach', label: POINT_OF_SAIL_LABELS['broad-reach'] },
  { id: 'run', label: POINT_OF_SAIL_LABELS.run },
]

export const pointOfSailLabel = (band: PointOfSail): string => POINT_OF_SAIL_LABELS[band]

export const pointOfSailLabelForId = (id: string): string | undefined =>
  Object.prototype.hasOwnProperty.call(POINT_OF_SAIL_LABELS, id) ? POINT_OF_SAIL_LABELS[id as PointOfSail] : undefined
