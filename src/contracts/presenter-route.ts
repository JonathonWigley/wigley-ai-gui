// A named moment a form or a turn passes the presenting session: `before-user` when a form reaches it for review,
// `after-user` when the user's answers reach it, `turn-end` when the owning session's turn ends.
export type PresenterHookPoint = 'before-user' | 'after-user' | 'turn-end';

// A form passing the presenting session, before or after the user answers it.
export interface PresenterFormStop {
  stop: 'before-user' | 'after-user';
  ownerSessionId: string;
  presentIn: string;
  formId: string;
  heading: string;
}

// The owning session's turn ended: `idle` when its turn finished, `rested` when its process ended.
export interface PresenterTurnEnd {
  stop: 'turn-end';
  ownerSessionId: string;
  presentIn: string;
  how: 'idle' | 'rested';
}

export type PresenterHookEvent = PresenterFormStop | PresenterTurnEnd;

// A behaviour registered for one hook point: the line it adds to that point's hand-off message, or null for none.
export type PresenterHook = {
  [P in PresenterHookPoint]: {
    stop: P;
    line(event: PresenterHookEvent & { stop: P }): string | null;
  };
}[PresenterHookPoint];

// One item of a form as a `before-user` hand-off names it: its `<noun> <n> "<title>"` label, its review text with
// the title once, and the research findings it cites.
export interface HandOffItem {
  label: string;
  text: string;
  cited: readonly string[];
}

// A block a presenter route adds to the `before-user` hand-off, written under `heading` between the Research and
// Images blocks. `lines` is called only with a `before-user` event; `signal` aborts once the hand-off stops waiting
// for it, at the sections' deadline or when the hold ends.
export interface PresenterSection {
  heading: string;
  lines(
    event: PresenterFormStop,
    items: readonly HandOffItem[],
    signal: AbortSignal,
  ): Promise<readonly string[]>;
}

// Which session presents an owning session's forms, as a presenter route answers it.
export interface PresenterRoute {
  // The app row id of the session whose popup presents the owner's forms.
  presentIn: string;
  // Whether the presenting session's agent reviews a form before the user sees it, and a workflow stage that declares a review.
  reviews: boolean;
  // The behaviours that add lines to the hand-off message at each hook point, in order.
  hooks: readonly PresenterHook[];
  // The sections the `before-user` hand-off writes, in order.
  sections?: readonly PresenterSection[];
}
