// @vitest-environment jsdom
// @vitest-environment-options {"url":"http://localhost/"}

import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import LessonView from '../LessonView'
import { COURSE_ID } from '../content'
import { storageKey } from '../progress'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Harness() {
  const [lessonId, setLessonId] = useState<string | null>(null)
  return (
    <LessonView
      lessonId={lessonId}
      onLessonChange={setLessonId}
      onExit={() => {}}
      onLaunchDrill={() => {}}
    />
  )
}

function textOf(node: Element): string {
  return node.textContent?.replace(/\s+/g, ' ').trim() ?? ''
}

function buttonByText(text: string): HTMLButtonElement {
  const button = Array.from(document.querySelectorAll('button')).find((candidate) =>
    textOf(candidate).includes(text),
  )
  if (!(button instanceof HTMLButtonElement)) throw new Error(`button not found: ${text}`)
  return button
}

function installStorage(): Storage {
  const values = new Map<string, string>()
  const storage: Storage = {
    get length() {
      return values.size
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => Array.from(values.keys())[index] ?? null,
    removeItem: (key) => {
      values.delete(key)
    },
    setItem: (key, value) => {
      values.set(key, value)
    },
  }
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage })
  return storage
}

async function click(button: HTMLButtonElement): Promise<void> {
  await act(async () => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

async function waitFor(assertion: () => void): Promise<void> {
  let lastError: unknown
  for (let i = 0; i < 10; i++) {
    try {
      assertion()
      return
    } catch (error) {
      lastError = error
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
    }
  }
  throw lastError
}

describe('LessonView DOM wiring', () => {
  let root: Root
  let host: HTMLDivElement
  let storage: Storage

  beforeEach(async () => {
    storage = installStorage()
    storage.clear()
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    await act(async () => {
      root.render(<Harness />)
    })
  })

  afterEach(() => {
    act(() => root?.unmount())
    host?.remove()
    storage?.clear()
  })

  it('opens a lesson, records the visit, and persists a checkpoint attempt', async () => {
    await click(buttonByText('The Boat and the Language'))

    await waitFor(() => {
      const raw = storage.getItem(storageKey(COURSE_ID))
      expect(raw).not.toBeNull()
      expect(JSON.parse(raw!).lessons['l1-boat-and-language'].status).toBe('in-progress')
    })

    await click(buttonByText('A halyard'))
    await click(buttonByText('Check'))

    await waitFor(() => {
      const raw = storage.getItem(storageKey(COURSE_ID))
      expect(raw).not.toBeNull()
      const checkpoint = JSON.parse(raw!).lessons['l1-boat-and-language'].checkpoints['l1-cp-halyard']
      expect(checkpoint.attempts).toMatchObject([
        {
          selectedId: 'halyard',
          correctAtTime: 'halyard',
          correct: true,
        },
      ])
    })
  })
})
