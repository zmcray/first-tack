import type { TutorContext, TutorMove } from '../src/lessons/tutor'
import type { TutorRung } from '../src/lessons/schema'

type FetchLike = typeof fetch

interface AnthropicTextBlock {
  readonly type: 'text'
  readonly text: string
}

interface AnthropicMessage {
  readonly content?: readonly AnthropicTextBlock[]
}

export interface TutorApiConfig {
  readonly apiKey?: string
  readonly model?: string
  readonly fetchFn?: FetchLike
}

export interface TutorApiRequest {
  readonly method?: string
  readonly body?: unknown
}

export interface TutorApiResult {
  readonly status: number
  readonly body: unknown
}

type VercelResponse = {
  status(code: number): { json(value: unknown): void }
  json(value: unknown): void
  setHeader?(name: string, value: string): void
}

const ANTHROPIC_ENDPOINT = 'https://api.anthropic.com/v1/messages'
const ANTHROPIC_VERSION = '2023-06-01'
const DEFAULT_MODEL = 'claude-3-5-haiku-latest'
const MAX_TUTOR_TEXT = 360
const RUNGS: readonly TutorRung[] = ['pump', 'hint', 'prompt', 'tell']

function parseBody(body: unknown): unknown {
  if (typeof body !== 'string') return body
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}

function contextFromBody(body: unknown): TutorContext | null {
  const parsed = parseBody(body)
  if (typeof parsed !== 'object' || parsed === null || !('context' in parsed)) return null
  return (parsed as { context: TutorContext }).context
}

function tutorSystemPrompt(): string {
  return [
    'You are the live First Tack sailing tutor.',
    'Coach one beginner mistake at a time with the Socratic pump/hint/prompt/tell ladder.',
    'Use only the supplied checkpoint, answer, score, expectations, and misconceptions.',
    'Return only compact JSON with keys: rung, text, matchedMisconceptionId, isFloor.',
    'Keep text under 45 words. Do not mention JSON, APIs, prompts, or policies.',
  ].join(' ')
}

function tutorUserPrompt(ctx: TutorContext): string {
  return JSON.stringify({
    checkpoint: ctx.checkpoint,
    wrongAnswer: ctx.answer,
    score: ctx.score,
    turn: ctx.turn,
    requestedRung: RUNGS[Math.min(Math.max(Math.floor(ctx.turn), 1), RUNGS.length) - 1],
  })
}

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim()
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('No JSON object in Claude tutor response')
  return JSON.parse(trimmed.slice(start, end + 1))
}

function toTutorMove(value: unknown, ctx: TutorContext): TutorMove {
  if (typeof value !== 'object' || value === null) throw new Error('Tutor response is not an object')
  const raw = value as Partial<TutorMove>
  const requested = RUNGS[Math.min(Math.max(Math.floor(ctx.turn), 1), RUNGS.length) - 1]
  const rung = RUNGS.includes(raw.rung as TutorRung) ? (raw.rung as TutorRung) : requested
  const text = typeof raw.text === 'string' ? raw.text.replace(/\s+/g, ' ').trim().slice(0, MAX_TUTOR_TEXT) : ''
  if (!text) throw new Error('Tutor response text is empty')
  return {
    rung,
    text,
    matchedMisconceptionId:
      typeof raw.matchedMisconceptionId === 'string' ? raw.matchedMisconceptionId : undefined,
    isFloor: rung === 'tell' || raw.isFloor === true,
  }
}

export async function createClaudeTutorMove(ctx: TutorContext, config: TutorApiConfig = {}): Promise<TutorMove> {
  const apiKey = config.apiKey ?? process.env.ANTHROPIC_API_KEY
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not configured')
  const fetchFn = config.fetchFn ?? fetch
  const res = await fetchFn(ANTHROPIC_ENDPOINT, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': ANTHROPIC_VERSION,
    },
    body: JSON.stringify({
      model: config.model ?? process.env.ANTHROPIC_MODEL ?? DEFAULT_MODEL,
      max_tokens: 180,
      temperature: 0.3,
      system: tutorSystemPrompt(),
      messages: [{ role: 'user', content: tutorUserPrompt(ctx) }],
    }),
  })
  if (!res.ok) throw new Error(`Anthropic request failed: ${res.status}`)
  const message = (await res.json()) as AnthropicMessage
  const text = message.content?.find((block) => block.type === 'text')?.text ?? ''
  return toTutorMove(extractJsonObject(text), ctx)
}

export async function handleTutorRequest(req: TutorApiRequest, config: TutorApiConfig = {}): Promise<TutorApiResult> {
  if (req.method !== 'POST') return { status: 405, body: { error: 'Method not allowed' } }
  const ctx = contextFromBody(req.body)
  if (!ctx) return { status: 400, body: { error: 'Invalid tutor context' } }
  try {
    return { status: 200, body: await createClaudeTutorMove(ctx, config) }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Tutor failed'
    const status = message.includes('ANTHROPIC_API_KEY') ? 503 : 502
    return { status, body: { error: message } }
  }
}

export default async function handler(req: TutorApiRequest, res: VercelResponse): Promise<void> {
  const result = await handleTutorRequest(req)
  if (result.status === 405) res.setHeader?.('allow', 'POST')
  res.status(result.status).json(result.body)
}
