import { definePlugin } from '../../shared/define-plugin';

export const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

// The number keys that pick a card's numbered choices and actions.
export const NUMBER_KEY_COUNT = DIGITS.length;

const CHOICE_LABEL = 'pick the numbered choice or action (again clears)';

// Forms' scopes are its view names, each titled for the key help.
export const formsManifest = definePlugin({
  id: 'forms',
  label: 'Forms',
  description: 'Shows each form an agent asks in a Form tab, to answer it.',
  dependsOn: {
    main: ['sessions', 'chat', 'mailbox'],
    page: ['sessions', 'markdown-blocks'],
  },
  reads: { main: [], page: [] },
  commands: {
    nextItem: { label: 'next item', group: 'items', runsIn: 'page' },
    prevItem: { label: 'previous item', group: 'items', runsIn: 'page' },
    firstItem: { label: 'first item', group: 'items', runsIn: 'page' },
    lastItem: { label: 'last item', group: 'items', runsIn: 'page' },
    nextLine: {
      label: 'next notice line or item',
      group: 'items',
      runsIn: 'page',
    },
    prevLine: {
      label: 'previous notice line or item',
      group: 'items',
      runsIn: 'page',
    },
    toggleNotice: {
      label: 'open or close the notice line',
      group: 'items',
      runsIn: 'page',
    },
    nextUnanswered: {
      label: 'next unanswered item',
      group: 'items',
      runsIn: 'page',
    },
    prevUnanswered: {
      label: 'previous unanswered item',
      group: 'items',
      runsIn: 'page',
    },
    choose: {
      label: CHOICE_LABEL,
      group: 'choices',
      runsIn: 'page',
      arg: 'number',
    },
    clearChoice: {
      label: 'clear the choice',
      group: 'choices',
      runsIn: 'page',
    },
    acceptRecommendation: {
      label: 'accept the recommendation, or open or close the notice line',
      group: 'choices',
      runsIn: 'page',
    },
    keepPick: {
      label: "keep the pick on a blind question's reveal",
      group: 'choices',
      runsIn: 'page',
    },
    toggleNotApplicable: {
      label: 'not applicable',
      group: 'answer',
      runsIn: 'page',
    },
    toggleDontAsk: {
      label: "don't ask me this",
      group: 'answer',
      runsIn: 'page',
    },
    // A card's click names its item by rail position, so a click never acts on
    // the item the focused box sits on; each `At` command is its key's twin.
    chooseAt: {
      label: 'pick the numbered choice on the item',
      group: 'choices',
      runsIn: 'page',
      arg: { item: 'number', number: 'number' },
    },
    clearChoiceAt: {
      label: 'clear the choice on the item',
      group: 'choices',
      runsIn: 'page',
      arg: 'number',
    },
    acceptRecommendationAt: {
      label: 'accept the recommendation on the item',
      group: 'choices',
      runsIn: 'page',
      arg: 'number',
    },
    keepPickAt: {
      label: 'keep the pick on the item',
      group: 'choices',
      runsIn: 'page',
      arg: 'number',
    },
    toggleNotApplicableAt: {
      label: 'not applicable on the item',
      group: 'answer',
      runsIn: 'page',
      arg: 'number',
    },
    toggleDontAskAt: {
      label: "don't ask me this on the item",
      group: 'answer',
      runsIn: 'page',
      arg: 'number',
    },
    toggleNoticeAt: {
      label: 'open or close the numbered notice line',
      group: 'items',
      runsIn: 'page',
      arg: 'number',
    },
    focusNoticeAt: {
      label: 'focus the numbered notice line',
      group: 'items',
      runsIn: 'page',
      arg: 'number',
    },
    focusItem: {
      label: 'focus the item',
      group: 'items',
      runsIn: 'page',
      arg: 'number',
    },
    pickRailItem: {
      label: 'pick the rail item',
      group: 'items',
      runsIn: 'page',
      arg: 'number',
    },
    reviewJumpAt: {
      label: 'jump to the review row',
      group: 'review',
      runsIn: 'page',
      arg: 'number',
    },
    editNotes: { label: 'notes box', group: 'boxes', runsIn: 'page' },
    editNote: { label: 'form note', group: 'boxes', runsIn: 'page' },
    nextBox: { label: 'next box', group: 'boxes', runsIn: 'page' },
    prevBox: { label: 'previous box', group: 'boxes', runsIn: 'page' },
    leaveBox: { label: 'leave the box', group: 'boxes', runsIn: 'page' },
    lineDown: { label: 'scroll a line down', group: 'view', runsIn: 'page' },
    lineUp: { label: 'scroll a line up', group: 'view', runsIn: 'page' },
    halfPageDown: {
      label: 'scroll half a page down',
      group: 'view',
      runsIn: 'page',
    },
    halfPageUp: {
      label: 'scroll half a page up',
      group: 'view',
      runsIn: 'page',
    },
    selectForm: {
      label: 'show the form',
      group: 'view',
      runsIn: 'page',
      arg: 'string',
    },
    nextForm: {
      label: 'next form in the popup',
      group: 'view',
      runsIn: 'page',
    },
    prevForm: {
      label: 'previous form in the popup',
      group: 'view',
      runsIn: 'page',
    },
    openReview: { label: 'review', group: 'review', runsIn: 'page' },
    closeReview: {
      label: 'back to the form',
      group: 'review',
      runsIn: 'page',
    },
    reviewNext: { label: 'next row', group: 'review', runsIn: 'page' },
    reviewPrev: { label: 'previous row', group: 'review', runsIn: 'page' },
    reviewTop: { label: 'first row', group: 'review', runsIn: 'page' },
    reviewBottom: { label: 'last row', group: 'review', runsIn: 'page' },
    reviewJump: {
      label: 'go to the item',
      group: 'review',
      runsIn: 'page',
    },
    submit: {
      label: 'send answers',
      group: 'review',
      runsIn: 'page',
      risky: true,
    },
    askCancel: { label: 'cancel the form', group: 'review', runsIn: 'page' },
    confirmCancel: {
      label: 'yes, cancel the form',
      group: 'confirm',
      runsIn: 'page',
    },
    cancelForm: {
      label: 'cancel an open form by its round id, with the reason',
      group: 'review',
      runsIn: 'main',
      arg: { round_id: 'string', reason: 'string' },
    },
    dismissConfirm: {
      label: 'keep the form',
      group: 'confirm',
      runsIn: 'page',
    },
    openPreview: {
      label: 'open the layout preview form',
      group: 'debug',
      runsIn: 'page',
    },
  },
  scopes: {
    forms: 'In the form',
    review: 'In the review',
    confirm: 'In the cancel confirmation',
    idle: 'With no form open',
  },
  settings: {
    autosaveDelayMs: 400,
    deadlineSeconds: 240,
    layout: 'default',
    probeBlindEnabled: true,
    probeBlindRate: 0.1,
    probeBlindMaxPerDay: 3,
    probeFormatEnabled: true,
    probeFormatRate: 0.5,
    probeSettleAuditEnabled: true,
    probeSettleAuditRate: 0.05,
    probeSettleAuditMaxPerDay: 1,
    probeRepeatEnabled: true,
    probeRepeatShare: 0.05,
    probeRepeatMaxPerDay: 1,
  },
  settingControls: { layout: 'layout' },
  settingInfo: {
    autosaveDelayMs: {
      label: 'Autosave delay',
      description:
        "How long after a change a form's draft is saved, in milliseconds.",
    },
    deadlineSeconds: {
      label: 'Form deadline',
      description:
        'How long an agent waits on a form before it gets a draft back, in seconds, when its session names no deadline.',
    },
    layout: {
      label: 'Layout',
      description:
        "The forms layout that draws what a form and its items do not name a layout for: a folder name in forms' layouts folder, or default.",
    },
    probeBlindEnabled: {
      label: 'Blind probes',
      description:
        "Whether an eligible question may show with the agent's pick hidden until you pick.",
    },
    probeBlindRate: {
      label: 'Blind probe rate',
      description:
        "The chance an eligible question shows with the agent's pick hidden until you pick.",
    },
    probeBlindMaxPerDay: {
      label: 'Blind probes a day',
      description:
        'The most blind probes drawn in a day, across every session.',
    },
    probeFormatEnabled: {
      label: 'Format probes',
      description:
        'Whether a scope or triage question with a reason per choice may show those reasons under every choice.',
    },
    probeFormatRate: {
      label: 'Format probe rate',
      description:
        'The chance a format-probed question shows a reason under every choice rather than under the recommended one only.',
    },
    probeSettleAuditEnabled: {
      label: 'Settle audits',
      description:
        'Whether the app asks the agent to send a decision it would have settled alone as a question, shown blind.',
    },
    probeSettleAuditRate: {
      label: 'Settle audit rate',
      description:
        'The chance each Decided notice in a submitted form makes a settle audit due.',
    },
    probeSettleAuditMaxPerDay: {
      label: 'Settle audits a day',
      description:
        'The most settle audits asked for in a day, across every session.',
    },
    probeRepeatEnabled: {
      label: 'Repeat probes',
      description:
        'Whether a form may end with a past blind question asked again, its choices shuffled.',
    },
    probeRepeatShare: {
      label: 'Repeat probe share',
      description:
        'The share of past blind questions, 14 to 42 days old, that are ever asked again.',
    },
    probeRepeatMaxPerDay: {
      label: 'Repeat probes a day',
      description:
        'The most repeated questions asked in a day, across every session.',
    },
  },
  themeTokens: {
    'origin-caused': { kind: 'color', default: 'var(--wg-status-error)' },
    'origin-pre-existing': { kind: 'color', default: '#eba0ac' },
    'origin-design': { kind: 'color', default: 'var(--wg-accent)' },
    'origin-nit': { kind: 'color', default: '#9399b2' },
    'severity-critical': { kind: 'color', default: 'var(--wg-status-error)' },
    'severity-important': {
      kind: 'color',
      default: 'var(--wg-status-attention)',
    },
    'severity-minor': { kind: 'color', default: 'var(--wg-fg-tertiary)' },
  },
});
