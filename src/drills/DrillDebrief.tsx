import type { Drill, GapCode } from './schema'
import { logConditionsLine, logDateLine } from './logbook'


/** Human-readable name for each gap, shown as the "gap" line of the debrief. */
const GAP_LABEL: Record<GapCode, string> = {
  'timed-out': 'Ran out of time',
  'drifted-to-no-go': 'Drifted into the no-go zone',
  'crossed-without-maneuvering': 'Crossed without maneuvering',
  'maneuvered-but-missed-gate': 'Missed the gate',
  'tried-to-tack-not-jibe': 'Tacked instead of jibed',
  'tried-to-jibe-not-tack': 'Jibed instead of tacked',
  'stalled-in-the-turn': 'Stalled in the turn',
}

/**
 * The post-attempt debrief in TASK-GAP-ACTION form: what you were asked (task),
 * where you fell short (gap, from the evaluator's typed code), and what to try
 * next (action, the authored copy). On a pass it shows why the skill matters.
 */
export function DrillDebrief({
  drill,
  outcome,
  onRetry,
  onExit,
}: {
  drill: Drill
  outcome: { readonly passed: boolean; readonly gap?: GapCode }
  onRetry: () => void
  onExit: () => void
}) {
  const action = outcome.passed
    ? drill.passText
    : (outcome.gap && drill.gapText[outcome.gap]) || 'Give it another go.'

  return (
    <div className="drill-overlay">
      <div className="drill-card drill-debrief">
        {/* Logbook-entry header: date line + conditions in B612 Mono. */}
        <p className="drill-log-date">{logDateLine()}</p>
        <p className="drill-log-conditions">{logConditionsLine(drill)}</p>

        <span className={`drill-stamp ${outcome.passed ? 'is-pass' : 'is-fail'}`}>
          {outcome.passed ? 'Passed' : 'Not yet'}
        </span>

        <p className="drill-debrief-line">
          <span className="drill-debrief-label">Task</span>
          {drill.objective}
        </p>

        {!outcome.passed && outcome.gap ? (
          <p className="drill-debrief-line is-gap">
            <span className="drill-debrief-label">Gap</span>
            {GAP_LABEL[outcome.gap]}
          </p>
        ) : null}

        <p className="drill-debrief-line">
          <span className="drill-debrief-label">{outcome.passed ? 'Why' : 'Action'}</span>
          {action}
        </p>

        <div className="drill-debrief-actions">
          <button type="button" className="drill-start" onClick={onRetry}>
            {outcome.passed ? 'Run it again' : 'Retry'}
          </button>
          <button type="button" className="drill-back" onClick={onExit}>
            Back to drills
          </button>
        </div>
      </div>
    </div>
  )
}
