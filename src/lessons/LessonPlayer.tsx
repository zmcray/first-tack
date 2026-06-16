import { CheckpointBlock, type CheckpointMissContext } from './blocks/CheckpointBlock'
import { DiagramBlock } from './blocks/DiagramBlock'
import { DrillLinkBlock } from './blocks/DrillLinkBlock'
import { ProseBlock } from './blocks/ProseBlock'
import type { TutorStrategy } from './tutor'
import type { CheckpointAttempt, CheckpointId, DrillRef, Lesson, LessonProgress } from './schema'

/**
 * Renders one lesson: its head (objectives), its blocks in order, and prev/next
 * navigation. Stateless about progress — it raises checkpoint attempts to the
 * owner (LessonView) and reflects completion via `progress`.
 */
export function LessonPlayer({
  lesson,
  progress,
  onAttempt,
  onLaunchDrill,
  onBack,
  onPrev,
  onNext,
  tutor,
}: {
  lesson: Lesson
  progress?: LessonProgress
  onAttempt: (checkpointId: CheckpointId, attempt: CheckpointAttempt, miss?: CheckpointMissContext) => void
  onLaunchDrill: (drill: DrillRef) => void
  onBack: () => void
  onPrev?: () => void
  onNext?: () => void
  /** Tutor strategy for checkpoint coaching. Defaults to the scripted tutor; MCR-181 injects an LLM here. */
  tutor?: TutorStrategy
}) {
  return (
    <article className="lesson">
      <header className="lesson-head">
        <button type="button" className="lesson-back" onClick={onBack}>
          ← Contents
        </button>
        <p className="lesson-eyebrow">
          Lesson {lesson.order}
          {progress?.status === 'complete' ? <span className="lesson-complete-tick"> · complete</span> : null}
        </p>
        <h1 className="lesson-title">{lesson.title}</h1>
        {lesson.subtitle ? <p className="lesson-subtitle">{lesson.subtitle}</p> : null}
        <ul className="lesson-objectives">
          {lesson.objectives.map((o, i) => (
            <li key={i}>{o}</li>
          ))}
        </ul>
      </header>

      <div className="lesson-body">
        {lesson.blocks.map((block) => {
          switch (block.kind) {
            case 'prose':
              return <ProseBlock key={block.id} body={block.body} margin={block.margin} />
            case 'diagram':
              // The block key IS the diagram's remount seam (parent-controlled
              // reset); append an attempt counter here to force a re-seed.
              return <DiagramBlock key={`${lesson.id}:${block.id}`} diagram={block.diagram} caption={block.caption} />
            case 'checkpoint':
              return (
                <CheckpointBlock
                  key={block.id}
                  checkpoint={block.checkpoint}
                  onAttempt={(attempt, miss) => onAttempt(block.checkpoint.id, attempt, miss)}
                  tutor={tutor}
                />
              )
            case 'drill':
              return (
                <DrillLinkBlock key={block.id} drill={block.drill} onLaunch={() => onLaunchDrill(block.drill)} />
              )
          }
        })}
      </div>

      <nav className="lesson-nav">
        {onPrev ? (
          <button type="button" className="lesson-nav-btn" onClick={onPrev}>
            ← Previous
          </button>
        ) : (
          <span />
        )}
        {onNext ? (
          <button type="button" className="lesson-nav-btn" onClick={onNext}>
            Next →
          </button>
        ) : (
          <span />
        )}
      </nav>
    </article>
  )
}
