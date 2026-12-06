import type { SavedProbe } from '../../contract';

// The preview's built-in sample: ask_round arguments holding every card kind,
// three notices (one per badge), long and short titles, inline code and a
// choice long enough to wrap. Its Defect groups a deferral choice under
// Follow-up, and its Decision and Nit each carry the reason for the deferral
// action they recommend. Its memory review offers Replace. Its last four
// questions fit the probes
// PREVIEW_ROUND_PROBES fixes on them.
export const PREVIEW_ROUND_ARGS: Record<string, unknown> = {
  heading: 'Layout preview',
  overview:
    'A sample form that shows every card the layout draws; nothing you answer here reaches an agent.',
  notices: [
    {
      title: 'Rail entries show their full title on hover',
      context:
        ':::tree\nRail\n  + each entry shows its full title on hover\n:::',
      badge: 'Applied',
    },
    {
      title: 'Long choices wrap under their number',
      context:
        ':::changes\n~ a long choice wraps under its number instead of running off the card\n:::',
      badge: 'Dispatched',
    },
    {
      title: 'Kept the sidebar on the left',
      context:
        'Decided to keep the sidebar on the left, since every mode already puts its list there.',
      badge: 'Decided',
    },
  ],
  findings: [
    {
      title: 'A closed session can still receive a form',
      origin: 'caused',
      severity: 'critical',
      impact:
        'An agent whose row the user closed sends a form that never shows, so the agent waits until its deadline.',
      finding:
        'The router looks the session up by `sessionId` after the row is gone, and drops the form without a reply.',
      choices: [
        {
          text: 'Bring the row back at the end of the list when a form arrives for it.',
          reason: 'The user sees the form where new sessions appear.',
        },
        {
          text: 'Refuse the form with an error naming the closed row, so the agent stops waiting at once and can tell the user why nothing showed.',
          reason: 'The agent learns of the problem without a deadline passing.',
        },
        {
          text: 'Keep the form queued until the user reopens the row.',
          reason: 'Nothing is lost, but nothing shows either.',
          action: 'follow_up',
        },
      ],
      recommend: 1,
      recommend_action: 'fix_now',
    },
    {
      title: 'Where theme tokens live',
      origin: 'design',
      impact:
        'Every layout reads colours by token name, so moving them later breaks user layouts.',
      finding:
        'Decide whether layouts read tokens as CSS variables or from a JSON object.',
      choices: [
        {
          text: 'CSS variables, as the default layout uses now.',
          reason: 'No new API; a theme change restyles every card at once.',
        },
        {
          text: 'A typed token object in the layout kit.',
          reason: 'Layouts that draw on canvas can read colours too.',
          action: 'follow_up',
        },
      ],
      recommend: 2,
      recommend_action: 'follow_up',
      action_reasons: {
        follow_up:
          'No layout draws on canvas yet, so a plan can weigh the token object when one does.',
      },
    },
    {
      title: 'Typo',
      origin: 'nit',
      impact: 'None.',
      finding: 'A comment says "recieve".',
      proof: '- comments are not shipped',
      choices: [{ text: 'Spell it "receive".', reason: 'It reads right.' }],
      recommend_action: 'leave_it',
      action_reasons: {
        leave_it: 'Comments are not shipped, so nobody reads the typo.',
      },
    },
  ],
  memory_reviews: [
    {
      title: 'Ask before every push',
      summary:
        'Keep, discard or replace the recorded rule that every push waits on a question in chat.',
      intro:
        'The rule decides when an agent stops to ask before `git push`. The user meets it as a chat question before each push.',
      rule: 'Ask the user before every push, whatever the branch.',
      evidence: [
        {
          lead: 'Built',
          text: 'The push guard now asks before a push to a protected branch.',
        },
        {
          lead: 'Unused',
          text: 'The last ten pushes to a feature branch were each approved at once.',
        },
      ],
      if_discarded:
        'Pushes to a feature branch go through without a question; the guard still asks before a protected branch.',
      record: 'managers/D7',
      replacement: 'Ask before a push to a protected branch only.',
      sources:
        '- the push guard: asks before `main` and every release branch\n' +
        '- the answers log: ten approvals in a row on feature branches',
      recommend: 3,
      rationale:
        'The guard already asks where a push can hurt, so the rule only needs to cover protected branches.',
    },
  ],
  questions: [
    {
      title: 'Card width',
      summary:
        'Pick how wide a card draws. Every card in the form popup takes this width, so it sets how long each line of context runs.',
      context:
        'Cards fill the main area today. On a wide window a line of context runs past a hundred characters, and the eye loses its place at the start of the next line.\n\n' +
        'A cap keeps each line short. The rail and the space around the card stay as they are.\n\n' +
        ':::details Sources\n' +
        '- the forms view: a card takes the full width of the main area\n' +
        ':::',
      choices: ['Full width', '72 characters', '96 characters'],
      recommend: 2,
      rationale: 'Lines of about 72 characters read fastest.',
    },
    {
      title:
        'What the form popup shows when a session has several forms waiting and the user switches away and back mid-answer',
      summary:
        'Choose which form the popup shows when the user comes back to a session that has several forms waiting.',
      context:
        'A session can hold several open forms at once, each a tab in the header of its one popup. The user can ' +
        'switch to another session halfway through an answer and come back.\n\n' +
        'Switching sessions keeps every answer typed so far, and a re-sent form is pre-filled from its saved answers. So ' +
        'nothing is lost either way; the choice is only which form greets the user on the way back.\n\n' +
        ':::details Sources\n' +
        '- the rail lists every item of the open form\n' +
        '- `FormsSession.open`:\n\n' +
        '```ts\n' +
        'interface FormsSession {\n' +
        '  open(args: unknown, toolUseId: string | null, signal: AbortSignal, options?: AgentFormOpenOptions): Promise<AnswersPayload>;\n' +
        '}\n' +
        '```\n' +
        ':::',
      choices: [
        'The form the user left, with every answer kept.',
        'The newest form, with the earlier one one key away.',
        'A list of the waiting forms to pick from.',
        'The oldest form still waiting.',
        'Whichever form has the nearest deadline.',
        'The form the user left, scrolled back to the top so the overview shows again before the item the user was on.',
      ],
      recommend: 1,
      rationale: 'Nothing moves under the user, and nothing typed is lost.',
    },
    {
      title: 'Where a session shows its cost',
      kind: 'design',
      summary:
        'Pick where a session shows what it has cost so far. Every session draws it in the same place.',
      context:
        'The cost is read from the session log today, and only the Usage tab shows it.',
      choices: [
        'In the title bar, beside the session label',
        'In the status line under the chat',
        "Only in the session's Usage tab, as now",
      ],
      recommend: 2,
      rationale:
        'The status line already holds the session state, and the title bar stays short.',
    },
    {
      title: 'Where the draft-save delay lives',
      kind: 'architecture',
      summary:
        'Choose which module waits before a typed answer is saved as a draft.',
      context:
        'The page saves a draft after each change. A delay keeps a burst of typing to one save.',
      choices: [
        'In the page, one timer per open form',
        'In the form service, beside the store',
        "In each kind's card",
      ],
      recommend: 1,
      rationale:
        'The page sees each keystroke, so one timer there covers every card.',
      settle_audit: {
        would_pick: 1,
        rule: "Internal plumbing inside one project is the agent's call.",
      },
    },
    {
      title: 'What the first rail search covers',
      kind: 'scope',
      summary: 'Pick what the rail search matches in its first version.',
      context:
        'The rail lists every item of the open form by title. A search box would narrow that list as the user types.',
      choices: [
        'Titles only',
        'Titles and context',
        'Titles, context and the answers typed so far',
      ],
      choice_reasons: [
        'The rail shows titles, so a match is always in view.',
        'Finds an item by a word its card holds but its title lacks.',
        'Finds an item by what the user wrote, at the cost of matching drafts.',
      ],
      recommend: 1,
      rationale:
        'Ship the smallest search, and widen it once titles fall short.',
    },
    {
      title: 'When to fix the flicker on a session switch',
      kind: 'triage',
      summary:
        'Decide when to fix the one-frame flicker the form popup shows on a session switch.',
      context:
        'Switching sessions draws the old form for one frame before the new one. Nothing is lost; the frame only looks wrong.',
      choices: [
        'Fix it now, in this change',
        'Add a follow-up and fix it next',
        'Leave it',
      ],
      choice_reasons: [
        'The popup code is open in this change already.',
        'Keeps this change to its scope, and the fix waits a day.',
        'One frame on a switch is rarely seen.',
      ],
      recommend: 2,
      rationale:
        'The fix touches the presenter, which this change leaves alone.',
    },
  ],
};

// The sample's probe draw, fixed so every probe card shows: a blind card, a
// settle-audit card, and one card in each format arm. Each index is 0-based in
// the sample's questions.
export const PREVIEW_ROUND_PROBES: readonly SavedProbe[] = [
  {
    index: 2,
    probe: 'blind',
    arm: 'blind',
    propensity: 1,
    first_pick: null,
    revealed_at: null,
  },
  {
    index: 3,
    probe: 'settle_audit',
    arm: 'blind',
    propensity: 1,
    first_pick: null,
    revealed_at: null,
  },
  {
    index: 4,
    probe: 'format',
    arm: 'reasons_recommended',
    propensity: 1,
    first_pick: null,
    revealed_at: null,
  },
  {
    index: 5,
    probe: 'format',
    arm: 'reasons_all',
    propensity: 1,
    first_pick: null,
    revealed_at: null,
  },
];
