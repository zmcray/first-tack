import type { ReactNode } from 'react'

/**
 * A prose block: Literata body in a 68ch measure, with an optional pilot-book
 * marginalia note in the gutter (DESIGN.md). `body`/`margin` are trusted author
 * content (ReactNode), rendered as-is.
 */
export function ProseBlock({ body, margin }: { body: ReactNode; margin?: ReactNode }) {
  return (
    <div className={`lesson-prose${margin ? ' has-margin' : ''}`}>
      <div className="lesson-prose-body">{body}</div>
      {margin ? <aside className="lesson-margin">{margin}</aside> : null}
    </div>
  )
}
