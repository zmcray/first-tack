import { scriptedTutor, type TutorContext, type TutorMove, type TutorRequestOptions, type TutorStrategy } from './tutor'

export interface ClaudeTutorOptions {
  readonly endpoint?: string
  readonly fetchFn?: typeof fetch
}

function isTutorMove(value: unknown): value is TutorMove {
  if (typeof value !== 'object' || value === null) return false
  const move = value as Partial<TutorMove>
  return (
    (move.rung === 'pump' || move.rung === 'hint' || move.rung === 'prompt' || move.rung === 'tell') &&
    typeof move.text === 'string' &&
    typeof move.isFloor === 'boolean'
  )
}

export function createClaudeTutor(options: ClaudeTutorOptions = {}): TutorStrategy {
  const endpoint = options.endpoint ?? '/api/tutor'
  const fetchFn = options.fetchFn ?? fetch

  return {
    async next(ctx: TutorContext, requestOptions?: TutorRequestOptions): Promise<TutorMove> {
      const res = await fetchFn(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ context: ctx }),
        signal: requestOptions?.signal,
      })
      if (!res.ok) throw new Error(`Claude tutor request failed: ${res.status}`)
      const json: unknown = await res.json()
      if (!isTutorMove(json)) throw new Error('Claude tutor returned malformed move')
      return json
    },
  }
}

export function withTutorFallback(primary: TutorStrategy, fallback: TutorStrategy = scriptedTutor): TutorStrategy {
  return {
    async next(ctx, options) {
      try {
        return await primary.next(ctx, options)
      } catch {
        return fallback.next(ctx, options)
      }
    },
  }
}

export function tutorFromEnv(): TutorStrategy | undefined {
  return import.meta.env.VITE_TUTOR_PROVIDER === 'claude'
    ? withTutorFallback(createClaudeTutor(), scriptedTutor)
    : undefined
}
