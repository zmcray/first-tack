import { describe, expect, it } from 'vitest'
import { createClaudeTutorMove, handleTutorRequest } from '../tutor'
import type { TutorContext } from '../../src/lessons/tutor'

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
    misconceptions: [{ id: 'm-sheet', text: 'sheet vs halyard' }],
    tutor: { hint: 'hint', prompt: 'prompt', tell: 'tell' },
  },
  answer: { optionId: 'sheet' },
  score: { correct: false, correctAnswer: 'halyard' },
  turn: 2,
}

describe('api tutor handler', () => {
  it('rejects non-POST requests', async () => {
    await expect(handleTutorRequest({ method: 'GET' })).resolves.toEqual({
      status: 405,
      body: { error: 'Method not allowed' },
    })
  })

  it('reports missing API key without calling Anthropic', async () => {
    const result = await handleTutorRequest({ method: 'POST', body: { context: ctx } }, { apiKey: '' })
    expect(result).toEqual({ status: 503, body: { error: 'ANTHROPIC_API_KEY is not configured' } })
  })

  it('turns an Anthropic JSON text block into a TutorMove', async () => {
    let outbound: unknown
    const fetchFn: typeof fetch = async (_input, init) => {
      outbound = JSON.parse(String(init?.body))
      return new Response(
        JSON.stringify({
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                rung: 'hint',
                text: 'A halyard raises; a sheet trims after the sail is up.',
                matchedMisconceptionId: 'm-sheet',
                isFloor: false,
              }),
            },
          ],
        }),
      )
    }

    const move = await createClaudeTutorMove(ctx, { apiKey: 'test-key', model: 'test-model', fetchFn })
    expect(move).toEqual({
      rung: 'hint',
      text: 'A halyard raises; a sheet trims after the sail is up.',
      matchedMisconceptionId: 'm-sheet',
      isFloor: false,
    })
    expect(outbound).toMatchObject({ model: 'test-model', max_tokens: 180 })
  })
})
