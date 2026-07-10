// @vitest-environment jsdom

import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { DEFAULT_WIND_LAYERS } from '../../render/windViz'
import { Hud, type HudModel } from '../Hud'

const MODEL: HudModel = {
  speedKn: 4.2,
  headingDeg: 87,
  twsKn: 9.1,
  twaDeg: -42,
  awsKn: 12.4,
  awaDeg: 28,
  rudder: 0,
  sailEasePct: 50,
  conditionsMode: 'steady',
  chopPct: 0,
}

beforeAll(() => {
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: () => null, setItem: () => undefined },
  })
})

const renderHud = (apparent: boolean): string =>
  renderToStaticMarkup(
    <Hud
      model={MODEL}
      windLayers={{ ...DEFAULT_WIND_LAYERS, apparent }}
      onToggleLayer={vi.fn()}
      onToggleConditions={vi.fn()}
      onRelaunch={vi.fn()}
      onOpenLessons={vi.fn()}
      onOpenDrills={vi.fn()}
    />,
  )

describe('Hud masthead wind', () => {
  it('always renders true wind and only adds distinct apparent wind when enabled', () => {
    const hidden = renderHud(false)
    expect(hidden).toContain('true wind')
    expect(hidden).toContain('rotate(-42deg)')
    expect(hidden).not.toContain('apparent wind ·')

    const shown = renderHud(true)
    expect(shown).toContain('true wind')
    expect(shown).toContain('apparent wind ·')
    expect(shown).toContain('rotate(-42deg)')
    expect(shown).toContain('rotate(28deg)')
    expect(shown).toContain('>9</span> kn')
    expect(shown).toContain('>12</span> kn')
  })
})
