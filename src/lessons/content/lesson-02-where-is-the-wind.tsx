import { toRad } from '../../sim'
import type { Lesson } from '../schema'

/**
 * Lesson 2 — Where Is the Wind? Finding wind direction, true vs apparent wind,
 * and telltale literacy (US Sailing's signature emphasis, KTD-8). Point-of-sail
 * checks score against the sim classifier (KTD-3); the wind angle 95° lands
 * cleanly in the beam-reach band (80–110°).
 */
export const lesson02: Lesson = {
  id: 'l2-where-is-the-wind',
  order: 2,
  requires: ['l1-boat-and-language'],
  title: 'Where Is the Wind?',
  subtitle: 'You cannot sail what you cannot find. The wind is invisible — so you read it.',
  objectives: [
    'Find the wind from ripples on the water, the shroud telltales, the masthead fly, and the feel on your face.',
    'Tell true wind (over the water) from apparent wind (what you feel on a moving boat).',
    'Read the jib telltales: both streaming is trimmed; a fluttering windward telltale means head up or sheet in.',
    'Explain why sailing downwind feels deceptively calm.',
  ],
  blocks: [
    {
      kind: 'prose',
      id: 'l2-intro',
      body: (
        <p>
          Every decision on a sailboat starts with one question: where is the wind coming
          from? You can't see it directly, so you learn to read it from the things it touches.
          Good sailors check the wind constantly, almost without thinking.
        </p>
      ),
      margin: <p>Ask it first, ask it always: where is the wind?</p>,
    },
    {
      kind: 'prose',
      id: 'l2-finding',
      body: (
        <>
          <p>Four reliable tells, from far to near:</p>
          <p>
            <strong>The water.</strong> A gust drags a dark, ruffled patch across the surface —
            a <em>cat's paw</em>. The ripples point downwind. <strong>The shroud telltales</strong>{' '}
            — short yarns tied to the side wires — stream straight back along the apparent wind.{' '}
            <strong>The masthead fly</strong> at the top of the mast swings to point into it. And{' '}
            <strong>your own face</strong>: turn your head until the wind is even on both ears and
            you are looking straight upwind.
          </p>
        </>
      ),
    },
    {
      kind: 'prose',
      id: 'l2-true-apparent',
      body: (
        <>
          <p>
            There are two winds, and beginners conflate them. <strong>True wind</strong> is the
            wind blowing over the water — what a flag on shore shows.{' '}
            <strong>Apparent wind</strong> is what you actually feel once the boat is moving: the
            true wind plus the wind of your own motion. It always feels shifted toward the bow and
            a little stronger than the true wind.
          </p>
          <p>
            This is why running downwind feels so calm: your boat speed subtracts from the wind,
            so the apparent wind drops. It is a trap — sailors carry too much sail downwind, then
            turn back upwind and suddenly meet the full true wind. Your sails and telltales always
            answer to the apparent wind.
          </p>
        </>
      ),
      margin: <p>Downwind lies to you. Calm on your cheek, full strength waiting upwind.</p>,
    },
    {
      kind: 'diagram',
      id: 'l2-wheel',
      diagram: { type: 'points-of-sail' },
      caption: (
        <p>
          Drag the wind marker around the rim. The boat stays bow-up; only the wind moves. Watch
          the name of the point of sail change — and the no-go wedge at the top, where no sail can
          drive the boat.
        </p>
      ),
    },
    {
      kind: 'checkpoint',
      id: 'l2-cp-beam',
      checkpoint: {
        id: 'l2-cp-beam',
        prompt: (
          <p>
            The wind is blowing squarely across your boat — about 95° off the bow, neither ahead
            nor behind. What point of sail is that?
          </p>
        ),
        question: { kind: 'point-of-sail', windRad: toRad(95) },
        misconceptions: [
          {
            id: 'l2-m-apparent',
            text: 'Confusing the felt (apparent) wind angle with the true wind angle that names the point of sail.',
            triggers: { bands: ['close-hauled', 'close-reach'] },
            remediation:
              'That is the felt (apparent) wind fooling you — it always sits forward of the true wind once the boat is moving, so it feels closer to the bow than it is. The point of sail is named by the TRUE wind, square across the boat.',
          },
        ],
        tutor: {
          pump: 'What makes you say that? The wind is square across the boat — neither ahead of you nor behind.',
          hint: 'When the true wind is roughly 90° off the bow — straight across the side — the boat is at its fastest, easiest point of sail.',
          prompt: 'Wind square on the side of the boat, about 90° off the bow, not ahead and not behind. Which band is that?',
          tell: 'Wind square across the boat — about 90° off the bow — is a beam reach, the fastest point of sail.',
        },
      },
    },
    {
      kind: 'prose',
      id: 'l2-telltales',
      body: (
        <>
          <p>
            The <strong>telltales</strong> on the jib are the single most useful instrument on the
            boat — a live readout of whether the sail is working. There are three states to learn:
          </p>
          <p>
            <strong>Both streaming aft</strong> — the sail is trimmed right, leave it.{' '}
            <strong>The windward telltale flutters</strong> — you are too close to the wind: head
            up away from it, or sheet in. <strong>The leeward telltale flutters</strong> — you are
            too far off: bear off toward the wind, or ease the sheet.
          </p>
        </>
      ),
    },
    {
      kind: 'checkpoint',
      id: 'l2-cp-telltale',
      checkpoint: {
        id: 'l2-cp-telltale',
        prompt: (
          <p>Your windward jib telltale is fluttering while the leeward one streams cleanly. What do you do?</p>
        ),
        question: {
          kind: 'identify',
          options: [
            { id: 'head-up', label: 'Head up, or sheet in' },
            { id: 'bear-off', label: 'Bear off, or ease the sheet' },
            { id: 'nothing', label: 'Nothing — both are fine' },
          ],
          answerId: 'head-up',
        },
        expectations: [
          { id: 'l2-e-telltale', text: 'Windward telltale fluttering → head up or sheet in.' },
        ],
        tutor: {
          pump: 'What makes you say that? A fluttering telltale means the airflow on that side of the sail has broken away.',
          hint: 'A windward telltale fluttering and a leeward one fluttering call for opposite corrections — match the windward flutter to its own fix.',
          prompt: 'The windward telltale is the one fluttering. The lesson’s fix for that is to head up or sheet in. Which option says that?',
          tell: 'Windward telltale fluttering → head up or sheet in, which re-attaches the flow. Bearing off and easing is the fix for the LEEWARD telltale; doing nothing leaves the sail stalled.',
        },
      },
    },
    {
      kind: 'drill',
      id: 'l2-drill-find',
      drill: {
        id: 'l2-drill-find-the-wind',
        subSkill: 'find-the-wind',
        label: <span>Go find the wind — sail and watch the telltales</span>,
      },
    },
  ],
}
