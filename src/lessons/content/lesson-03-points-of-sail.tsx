import { toRad } from '../../sim'
import type { Lesson } from '../schema'

/**
 * Lesson 3 — Points of Sail and the No-Go Zone. The points of sail, the no-go
 * zone + beating, and port vs starboard tack (US Sailing voice, KTD-8).
 * Point-of-sail checks score against the sim classifier; angles are chosen
 * mid-band (close-hauled 48°, beam 95°) and the no-go check uses 20° — STRICTLY
 * inside the wedge, because the classifier uses `<` so exactly 40° is
 * close-hauled (KTD-3).
 */
export const lesson03: Lesson = {
  id: 'l3-points-of-sail',
  order: 3,
  requires: ['l2-where-is-the-wind'],
  title: 'Points of Sail and the No-Go Zone',
  subtitle: 'Every direction you can sail has a name — and one direction you cannot.',
  objectives: [
    'Name the points of sail: head-to-wind, close-hauled, close reach, beam reach, broad reach, run.',
    'Describe the no-go zone, why you stall in irons, and how to reach an upwind mark by beating.',
    'Tell port tack from starboard tack — named for the side the wind comes from.',
  ],
  blocks: [
    {
      kind: 'prose',
      id: 'l3-intro',
      body: (
        <>
          <p>
            A boat can sail at almost any angle to the wind, and each angle has a name. Start
            pointed near the wind and turn away from it: you pass through{' '}
            <strong>close-hauled</strong> (as close to the wind as the boat will go), then{' '}
            <strong>close reach</strong>, <strong>beam reach</strong> (wind across the side),{' '}
            <strong>broad reach</strong>, and finally <strong>running</strong> with the wind behind
            you. These are the <strong>points of sail</strong>.
          </p>
        </>
      ),
    },
    {
      kind: 'diagram',
      id: 'l3-wheel',
      diagram: { type: 'points-of-sail' },
      caption: <p>Drag the wind around the rim and name each band as you reach it. The hatched wedge at the top is the no-go zone.</p>,
    },
    {
      kind: 'checkpoint',
      id: 'l3-cp-close-hauled',
      checkpoint: {
        id: 'l3-cp-close-hauled',
        prompt: <p>You are sailing as close to the wind as the boat will go — about 48° off it, sails sheeted in hard. What point of sail is that?</p>,
        question: { kind: 'point-of-sail', windRad: toRad(48) },
        tutor: {
          pump: 'What makes you say that? You are as close to the wind as the boat will sail, sheets hauled in hard.',
          hint: 'Sailing as close to the wind as you can, sails sheeted in tight — that band sits just outside the no-go zone.',
          prompt: 'About 48° off the wind, the closest you can point and still drive forward. Which band is that?',
          tell: 'Sailing as close to the wind as the boat will go — about 45–50° off it — is close-hauled, just outside the no-go zone.',
        },
      },
    },
    {
      kind: 'checkpoint',
      id: 'l3-cp-beam',
      checkpoint: {
        id: 'l3-cp-beam',
        prompt: <p>You bear away until the wind is square on the side of the boat, about 95° off the bow. What point of sail is that?</p>,
        question: { kind: 'point-of-sail', windRad: toRad(95) },
        tutor: {
          pump: 'What makes you say that? You have borne away until the wind is square on the side of the boat.',
          hint: 'With the wind straight across the side — about 90° off the bow — you reach the fastest, most forgiving band.',
          prompt: 'Wind square on the beam of the boat, about 90° off the bow, neither ahead nor behind. Which band is that?',
          tell: 'Wind square on the side of the boat — about 90° off the bow — is a beam reach.',
        },
      },
    },
    {
      kind: 'prose',
      id: 'l3-nogo',
      body: (
        <>
          <p>
            There is one direction you cannot sail: straight at the wind. Within a wedge of roughly
            45° either side of the wind — the <strong>No-Go Zone</strong> — the sails only flap and
            the boat slows and stops. Stuck there, head-to-wind with no steerage, you are{' '}
            <strong>in irons</strong>.
          </p>
          <p>
            So how do you reach a mark directly upwind? You <strong>beat</strong>: sail close-hauled
            on one side of the wind, then turn through it and sail close-hauled on the other,
            zig-zagging your way up. You never point at the mark — you point on either side of it.
          </p>
        </>
      ),
      margin: <p>You can't sail at the wind. You sail across it, twice, to climb it.</p>,
    },
    {
      kind: 'checkpoint',
      id: 'l3-cp-nogo',
      checkpoint: {
        id: 'l3-cp-nogo',
        prompt: <p>You try to sail straight toward where the wind is coming from, only about 20° off it. The sails flap and the boat dies. What "point of sail" is that?</p>,
        question: { kind: 'point-of-sail', windRad: toRad(20) },
        misconceptions: [
          {
            id: 'l3-m-nogo',
            text: 'Believing you can point straight at an upwind destination rather than beating to it.',
            triggers: { bands: ['close-hauled'] },
            remediation:
              'Twenty degrees off the wind is inside the no-go wedge — too close to sail, not merely close-hauled. You cannot point straight at an upwind mark; you beat to it, close-hauled on each side of the wind.',
          },
        ],
        tutor: {
          pump: 'What makes you say that? The sails are only flapping and the boat has stopped — is it driving at all?',
          hint: 'Within roughly 45° either side of the wind the sails just flap and the boat stalls. That wedge has a name of its own.',
          prompt: 'Only 20° off the wind, sails luffing, boat dead in the water — inside the wedge you cannot sail. What is that zone called?',
          tell: 'Twenty degrees off the wind is the no-go zone — too close to sail. Stuck head-to-wind there you are in irons; to go upwind you beat instead.',
        },
      },
    },
    {
      kind: 'prose',
      id: 'l3-tacks',
      body: (
        <>
          <p>
            One last pair of words. A boat is on a <strong>tack</strong> named for the side the
            wind comes over. Wind over the <strong>starboard</strong> side, boom swung out to port:
            you are on <strong>starboard tack</strong>. Wind over the <strong>port</strong> side:{' '}
            <strong>port tack</strong>. It matters because, out on the water, starboard tack has the
            right of way — a rule you will meet again in the rules lesson.
          </p>
        </>
      ),
    },
    {
      kind: 'checkpoint',
      id: 'l3-cp-tack',
      checkpoint: {
        id: 'l3-cp-tack',
        prompt: <p>The wind is coming over your port side, and the boom is swung out to starboard. Which tack are you on?</p>,
        question: {
          kind: 'identify',
          options: [
            { id: 'port', label: 'Port tack' },
            { id: 'starboard', label: 'Starboard tack' },
          ],
          answerId: 'port',
        },
        misconceptions: [
          {
            id: 'l3-m-tack',
            text: 'Naming the tack for the side the boom is on rather than the side the wind comes from.',
            triggers: { optionIds: ['starboard'] },
            remediation:
              'You named the tack for the boom — but a tack is named for the side the WIND comes over, not where the boom sits. The wind is over your port side, so it is port tack.',
          },
        ],
        tutor: {
          pump: 'What makes you say that? A tack is named for the wind, not the boom.',
          hint: 'A boat’s tack is named for the side the wind comes over. The boom always swings out to the other side.',
          prompt: 'The wind comes over your port side. A tack takes the name of the wind’s side — so which tack is this?',
          tell: 'A tack is named for the side the wind comes over, not the boom. Wind over the port side is port tack; the boom swinging to starboard is just the result.',
        },
      },
    },
    {
      kind: 'drill',
      id: 'l3-drill-ladder',
      drill: {
        id: 'l3-drill-points-of-sail-ladder',
        subSkill: 'points-of-sail-ladder',
        label: <span>Sail the ladder — pause at every point of sail</span>,
      },
    },
  ],
}
