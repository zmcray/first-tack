import type { Lesson } from '../schema'

/**
 * Lesson 1 — The Boat and the Language. Terminology + the presail check, in US
 * Sailing's canonical voice (KTD-8). Authored in U1 as the schema's first real
 * consumer (vertical slice) so a wrong contract surfaces at schema-design time.
 *
 * DATA ONLY — no component export (react-refresh/only-export-components). Prose
 * is trusted author content (ReactNode); the structured fields are validated.
 */
export const lesson01: Lesson = {
  id: 'l1-boat-and-language',
  order: 1,
  title: 'The Boat and the Language',
  subtitle: 'Terminology comes first — half of learning to sail is learning the words.',
  objectives: [
    'Name the major parts of the boat and rig: hull, keel, rudder, tiller, mast, boom.',
    'Tell standing rigging (the fixed wires that hold the mast up) from running rigging (the lines you pull).',
    'Name the parts of a sail: head, tack, clew, foot, luff, leech.',
    'Use the orientation words: port and starboard, bow and stern, windward and leeward.',
    "Run US Sailing's three-part presail check before leaving the dock.",
  ],
  blocks: [
    {
      kind: 'prose',
      id: 'l1-intro',
      body: (
        <p>
          Experienced sailors will tell you that most of learning to sail is learning the
          language. The words are not decoration — each one names a part or an action you
          will need the moment the boat is moving. We will introduce them as we go, not as
          a glossary to memorize. Start here, on a boat that is not going anywhere yet.
        </p>
      ),
      margin: <p>Names before motion. You cannot trim a clew you cannot find.</p>,
    },
    {
      kind: 'prose',
      id: 'l1-hull-keel',
      body: (
        <>
          <p>
            The <strong>hull</strong> is the body of the boat; the <strong>bow</strong> is
            the front, the <strong>stern</strong> the back. Hanging beneath the hull is the{' '}
            <strong>keel</strong> — and it is not ballast you forget about. The keel does two
            jobs every second you sail: its weight keeps the boat upright, and its blade keeps
            the boat from sliding sideways across the water. Without it you could not sail
            toward the wind at all.
          </p>
          <p>
            You steer with the <strong>rudder</strong>, the blade at the stern, which you move
            with the <strong>tiller</strong> (a handle) or a wheel. A keelboat like this one
            uses a tiller.
          </p>
        </>
      ),
    },
    {
      kind: 'prose',
      id: 'l1-rig',
      body: (
        <>
          <p>
            The <strong>mast</strong> stands up; the <strong>boom</strong> runs aft from its
            base and holds the bottom of the mainsail. The wires that hold the mast up never
            move while you sail — the <strong>forestay</strong> and <strong>backstay</strong>{' '}
            fore and aft, the <strong>shrouds</strong> to the sides. That is{' '}
            <strong>standing rigging</strong>.
          </p>
          <p>
            The lines you actually handle are <strong>running rigging</strong>:{' '}
            <strong>halyards</strong> raise the sails, and <strong>sheets</strong> trim them in
            and out. A halyard goes up; a sheet comes in. Keep those two straight and most of
            the rest follows.
          </p>
        </>
      ),
    },
    {
      kind: 'prose',
      id: 'l1-sails',
      body: (
        <>
          <p>
            This boat is a sloop: a <strong>mainsail</strong> behind the mast and a{' '}
            <strong>jib</strong> in front of it. Every sail has the same three corners — the{' '}
            <strong>head</strong> (top), the <strong>tack</strong> (lower forward corner), and
            the <strong>clew</strong> (lower aft corner) — and three edges: the{' '}
            <strong>luff</strong> (forward), the <strong>leech</strong> (aft), and the{' '}
            <strong>foot</strong> (bottom).
          </p>
          <p>
            Near the luff you will see short yarns called <strong>telltales</strong>. Ignore
            them for now — in the next lesson they become the single most useful thing on the
            boat for reading the wind.
          </p>
        </>
      ),
    },
    {
      kind: 'checkpoint',
      id: 'l1-cp-halyard',
      checkpoint: {
        id: 'l1-cp-halyard',
        prompt: <p>Which line do you pull to raise a sail?</p>,
        question: {
          kind: 'multiple-choice',
          options: [
            { id: 'halyard', label: 'A halyard' },
            { id: 'sheet', label: 'A sheet' },
            { id: 'shroud', label: 'A shroud' },
            { id: 'forestay', label: 'The forestay' },
          ],
          answerId: 'halyard',
        },
        expectations: [{ id: 'l1-e-halyard', text: 'Halyards raise sails; sheets trim them.' }],
        misconceptions: [
          {
            id: 'l1-m-standing',
            text: 'Confusing standing rigging (shroud/forestay) with running rigging (halyard/sheet).',
            triggers: { optionIds: ['shroud', 'forestay'] },
            remediation:
              'That one is standing rigging — fixed wire that holds the mast up. It never moves a sail. You want running rigging: the line that hauls a sail aloft.',
          },
        ],
        tutor: {
          pump: 'What makes you say that? Picture the line doing the job — does it lift the sail up the mast, or just hold the rig in place?',
          hint: 'Lines split into two families: running rigging that moves sails, and standing rigging that holds the mast. You want the one that hauls a sail up.',
          prompt: 'The line that raises a sail runs up the mast and is named for that haul. Which option is the hauling line, not a stay or a trimming line?',
          tell: 'A halyard raises a sail — it hauls it up the mast. Sheets only trim a sail once it is up; shrouds and the forestay are standing rigging that holds the mast.',
        },
      },
    },
    {
      kind: 'prose',
      id: 'l1-orientation',
      body: (
        <>
          <p>
            Facing forward toward the bow, your left hand is <strong>port</strong> and your
            right is <strong>starboard</strong>. These never change with which way you happen
            to be looking — port is always the same side of the boat.
          </p>
          <p>
            Two more words do all the work in the lessons ahead:{' '}
            <strong>windward</strong> is the side the wind hits first, and{' '}
            <strong>leeward</strong> is the side it leaves. The wind defines them, not the boat.
          </p>
        </>
      ),
      margin: <p>Port has four letters; so does left. A small crutch that never fails.</p>,
    },
    {
      kind: 'diagram',
      id: 'l1-orientation-wheel',
      diagram: { type: 'points-of-sail', readOnly: true },
      caption: (
        <p>
          The boat sits bow-up; the marker on the rim is the wind. The side the marker is on
          is <em>windward</em>; the far side is <em>leeward</em>. We come back to this wheel to
          name the points of sail in Lesson 3.
        </p>
      ),
    },
    {
      kind: 'checkpoint',
      id: 'l1-cp-windward',
      checkpoint: {
        id: 'l1-cp-windward',
        prompt: (
          <p>
            You face the bow and feel the wind on your right cheek — it is coming over the
            boat's right side. Which side is windward?
          </p>
        ),
        question: {
          kind: 'identify',
          options: [
            { id: 'starboard', label: 'Starboard (the right side)' },
            { id: 'port', label: 'Port (the left side)' },
          ],
          answerId: 'starboard',
        },
        misconceptions: [
          {
            id: 'l1-m-windward',
            text: 'Thinking windward is a fixed side of the boat rather than the side the wind comes from.',
            triggers: { optionIds: ['port'] },
            remediation:
              'Windward is not a fixed side of the boat — it is whichever side the wind reaches first. The wind is on your right cheek, so it hits the starboard side first.',
          },
        ],
        tutor: {
          pump: 'What makes you say that? Feel which side the wind reaches first, then name that side of the boat.',
          hint: 'Windward is not left or right by habit — it is the side the wind hits first. Which side of the boat does the wind reach?',
          prompt: 'The wind is on your right cheek, so it arrives over the boat’s right-hand side. What do we call the right side of a boat?',
          tell: 'Windward is the side the wind hits first. The wind is on your right cheek, so it comes over the starboard side — starboard is windward here.',
        },
      },
    },
    {
      kind: 'prose',
      id: 'l1-presail',
      body: (
        <>
          <p>
            Before the boat leaves the dock, US Sailing teaches a three-part{' '}
            <strong>presail check</strong>: confirm <strong>flotation</strong> (the boat and
            everyone's life jackets), confirm the <strong>required safety equipment</strong> is
            aboard and working, and give the <strong>crew indoctrination</strong> — a short
            briefing so everyone knows the plan, the hazards, and what to do if someone goes
            overboard.
          </p>
          <p>Nothing sails until those three are handled. Safety is the first skill, not the last.</p>
        </>
      ),
    },
    {
      kind: 'checkpoint',
      id: 'l1-cp-presail',
      checkpoint: {
        id: 'l1-cp-presail',
        prompt: <p>Which of these is one of the three parts of the presail check?</p>,
        question: {
          kind: 'multiple-choice',
          options: [
            { id: 'crew', label: 'Crew indoctrination (the briefing)' },
            { id: 'polish', label: 'Polishing the brightwork' },
            { id: 'spinnaker', label: 'Hoisting the spinnaker' },
            { id: 'forecast', label: 'Memorizing the tide tables' },
          ],
          answerId: 'crew',
        },
        expectations: [
          { id: 'l1-e-presail', text: 'Presail check = flotation, required equipment, crew indoctrination.' },
        ],
        tutor: {
          pump: 'What makes you say that? The presail check is about safety before you leave the dock, not sailing performance.',
          hint: 'The three parts of the presail check are all safety before casting off — flotation, the required equipment, and briefing the crew.',
          prompt: 'One option is the short safety briefing every crew gets before leaving the dock. Which one is that briefing?',
          tell: 'The presail check is flotation, required safety equipment, and crew indoctrination (the briefing). Polishing brightwork, hoisting a spinnaker, and tide tables are not part of it.',
        },
      },
    },
    {
      kind: 'drill',
      id: 'l1-drill-tour',
      drill: {
        id: 'l1-drill-boat-tour',
        subSkill: 'boat-tour',
        label: <span>Take the helm — sail the boat you just named</span>,
      },
    },
  ],
}
