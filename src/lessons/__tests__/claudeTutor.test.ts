import { describe, expect, it } from 'vitest'
import { createClaudeTutor, withTutorFallback } from '../claudeTutor'
import { scriptedTutor, type TutorContext, type TutorMove, type TutorStrategy } from '../tutor'

const ctx: TutorContext = {
  checkpoint: {
    id: 'cp',
    promptText: 'Which line raises the sail?',
    question: {
      kind: 'multiple-choice',
      options: [
        { id: 'halyard', label: 'A halyard' },
        { id: 'sheet', label: 'A sheet' },
      ],
      answerId: 'halyard',
    },
    tutor: { hint: 'hint', prompt: 'prompt', tell: 'tell' },
  },
  answer: { optionId: 'sheet' },
  score: { correct: false, correctAnswer: 'halyard' },
  turn: 2,
}

describe('createClaudeTutor', () => {
  it('posts tutor context to the API and returns a TutorMove', async () => {
    let body: unknown
    const fetchFn: typeof fetch = async (_input, init) => {
      body = JSON.parse(String(init?.body))
      return new Response(JSON.stringify({ rung: 'hint', text: 'Think about running rigging.', isFloor: false }))
    }

    const move = await createClaudeTutor({ endpoint: '/test-tutor', fetchFn }).next(ctx)
    expect(body).toEqual({ context: ctx })
    expect(move).toEqual({ rung: 'hint', text: 'Think about running rigging.', isFloor: false })
  })

  it('rejects non-2xx API responses', async () => {
    const fetchFn: typeof fetch = async () => new Response('missing key', { status: 503 })
    await expect(createClaudeTutor({ fetchFn }).next(ctx)).rejects.toThrow('Claude tutor request failed: 503')
  })

  it('rejects malformed API responses', async () => {
    const fetchFn: typeof fetch = async () => new Response(JSON.stringify({ text: 'no rung' }))
    await expect(createClaudeTutor({ fetchFn }).next(ctx)).rejects.toThrow('malformed')
  })
})

describe('withTutorFallback', () => {
  it('falls back to the scripted tutor if the live strategy fails', async () => {
    const failing: TutorStrategy = {
      next: async () => {
        throw new Error('offline')
      },
    }

    const move = await withTutorFallback(failing, scriptedTutor).next(ctx)
    expect(move).toMatchObject({ rung: 'hint', text: 'hint' } satisfies Partial<TutorMove>)
  })
})
