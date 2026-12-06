import { describe, expect, it } from 'vitest';
import { createListeners } from '../../../shared/listeners';
import { createRegistrations } from '../../../shared/registrations';
import {
  NEEDS_YOU_ACTIVITY,
  type RowActivity,
  type RowTag,
  type SessionDrawerView,
  type SessionPart,
  type SessionPopupView,
  type SessionsPageExports,
  type SessionTabView,
} from '../contract';
import { sessionsPageView } from './consumer-view';

const LEAD: RowTag = { text: 'Lead', tone: 'accent-outline' };

// Records `setActivity` and `setRowTag` calls and counts each handle's
// disposes, by what it was added for; `removed.tell` removes a session.
function fakeExports() {
  const removed = createListeners<string>();
  const activities: [string, string, RowActivity | null][] = [];
  const tags: [string, string, RowTag | null][] = [];
  const disposes = {
    tab: 0,
    popup: 0,
    drawer: 0,
    rowPart: 0,
    barPart: 0,
    section: 0,
    showOnly: 0,
  };
  const exports: SessionsPageExports = {
    cutToTitleLimit: (text) => text,
    addTab: () => ({
      select: () => undefined,
      isVisible: () => false,
      dispose: () => {
        disposes.tab++;
      },
    }),
    addPopup: () => ({
      setStatus: () => undefined,
      open: () => undefined,
      hide: () => undefined,
      isVisible: () => false,
      dispose: () => {
        disposes.popup++;
      },
    }),
    addDrawer: () => ({
      open: () => undefined,
      close: () => undefined,
      isOpen: () => false,
      returnFocus: () => undefined,
      dispose: () => {
        disposes.drawer++;
      },
    }),
    addRowPart: () => ({
      dispose: () => {
        disposes.rowPart++;
      },
    }),
    drawSlimParts: () => ({ dispose: () => undefined }),
    addBarPart: () => ({
      dispose: () => {
        disposes.barPart++;
      },
    }),
    addSection: () => ({
      dispose: () => {
        disposes.section++;
      },
    }),
    showOnly: () => ({
      dispose: () => {
        disposes.showOnly++;
      },
    }),
    activate: () => undefined,
    closeSession: () => Promise.resolve(true),
    shownSessionId: () => null,
    setActivity: (sessionId, sourceId, activity) =>
      activities.push([sessionId, sourceId, activity]),
    setRowTag: (sessionId, sourceId, tag) =>
      tags.push([sessionId, sourceId, tag]),
    orderRowTags: () => undefined,
    rowInFocus: () => null,
  };
  return { exports, activities, tags, disposes, removed };
}

describe('sessionsPageView', () => {
  it('disposes the tabs, popups, parts, sections and showOnly holds a consumer added when its registrations dispose', () => {
    const { exports, disposes, removed } = fakeExports();
    const consumer = createRegistrations();
    const view = sessionsPageView(exports, consumer, removed.add);
    const part: SessionPart = { id: 'part', build: () => ({}) };

    view.addTab('s1', { id: 'tab' } as SessionTabView);
    view.addPopup('s1', { id: 'popup' } as SessionPopupView);
    view.addDrawer('s1', { id: 'drawer' } as SessionDrawerView);
    view.addRowPart(part);
    view.addBarPart(part);
    view.addSection({
      id: 'section',
      label: 'Section',
      order: 0,
      claims: () => false,
    });
    view.showOnly('section');
    consumer.dispose();

    expect(disposes).toEqual({
      tab: 1,
      popup: 1,
      drawer: 1,
      rowPart: 1,
      barPart: 1,
      section: 1,
      showOnly: 1,
    });
  });

  it('clears each activity the consumer still holds when its registrations dispose', () => {
    const { exports, activities, removed } = fakeExports();
    const consumer = createRegistrations();
    const view = sessionsPageView(exports, consumer, removed.add);

    view.setActivity('s1', 'src', NEEDS_YOU_ACTIVITY);
    view.setActivity('s2', 'src', NEEDS_YOU_ACTIVITY);
    view.setActivity('s2', 'src', null);
    const setBefore = activities.length;
    consumer.dispose();

    expect(activities.slice(setBefore)).toEqual([['s1', 'src', null]]);
  });

  it("forgets a removed session's tabs, popups and drawer, keeping another session's and a tab added again", () => {
    const { exports, disposes, removed } = fakeExports();
    const consumer = createRegistrations();
    const view = sessionsPageView(exports, consumer, removed.add);

    view.addTab('s1', { id: 'tab-a' } as SessionTabView);
    view.addTab('s1', { id: 'tab-b' } as SessionTabView);
    view.addPopup('s1', { id: 'popup-a' } as SessionPopupView);
    view.addTab('s2', { id: 'tab-c' } as SessionTabView);
    view.addPopup('s2', { id: 'popup-b' } as SessionPopupView);
    view.addDrawer('s1', { id: 'drawer-a' } as SessionDrawerView);
    view.addDrawer('s2', { id: 'drawer-b' } as SessionDrawerView);
    removed.tell('s1');
    expect(disposes).toMatchObject({ tab: 2, popup: 1, drawer: 1 });

    view.addTab('s1', { id: 'tab-d' } as SessionTabView);
    consumer.dispose();
    expect(disposes).toMatchObject({ tab: 4, popup: 2, drawer: 2 });
  });

  it("forgets a removed session's activities, keeping another session's", () => {
    const { exports, activities, removed } = fakeExports();
    const consumer = createRegistrations();
    const view = sessionsPageView(exports, consumer, removed.add);

    view.setActivity('s1', 'src', NEEDS_YOU_ACTIVITY);
    view.setActivity('s1', 'other', NEEDS_YOU_ACTIVITY);
    view.setActivity('s2', 'src', NEEDS_YOU_ACTIVITY);
    removed.tell('s1');
    const setBefore = activities.length;
    consumer.dispose();

    expect(activities.slice(setBefore)).toEqual([['s2', 'src', null]]);
  });

  it('clears each row tag the consumer still holds when its registrations dispose', () => {
    const { exports, tags, removed } = fakeExports();
    const consumer = createRegistrations();
    const view = sessionsPageView(exports, consumer, removed.add);

    view.setRowTag('s1', 'src', LEAD);
    view.setRowTag('s2', 'src', LEAD);
    view.setRowTag('s2', 'src', null);
    const setBefore = tags.length;
    consumer.dispose();

    expect(tags.slice(setBefore)).toEqual([['s1', 'src', null]]);
  });

  it("forgets a removed session's row tags, keeping another session's", () => {
    const { exports, tags, removed } = fakeExports();
    const consumer = createRegistrations();
    const view = sessionsPageView(exports, consumer, removed.add);

    view.setRowTag('s1', 'src', LEAD);
    view.setRowTag('s1', 'other', LEAD);
    view.setRowTag('s2', 'src', LEAD);
    removed.tell('s1');
    const setBefore = tags.length;
    consumer.dispose();

    expect(tags.slice(setBefore)).toEqual([['s2', 'src', null]]);
  });
});
