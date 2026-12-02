import type { Disposable, Registrations } from '../../../contracts/disposable';
import { createRegistrations } from '../../../shared/registrations';
import type { SessionsPageExports } from '../contract';

// The (sessionId, sourceId) pairs one dependent last set to a non-null value,
// by a key made of both: `note` records a set, `clear` unsets every pair still
// held through `unset`, and `forget` drops a session's pairs, which sessions
// has already dropped.
function heldPairs(unset: (sessionId: string, sourceId: string) => void) {
  const held = new Map<string, [string, string]>();
  return {
    note(sessionId: string, sourceId: string, isSet: boolean) {
      const key = JSON.stringify([sessionId, sourceId]);
      if (isSet) {
        held.set(key, [sessionId, sourceId]);
      } else {
        held.delete(key);
      }
    },
    clear() {
      for (const [sessionId, sourceId] of held.values()) {
        unset(sessionId, sourceId);
      }
      held.clear();
    },
    forget(sessionId: string) {
      for (const [key, [heldSessionId]] of held) {
        if (heldSessionId === sessionId) {
          held.delete(key);
        }
      }
    },
  };
}

// One dependent's view of sessions' page exports: every tab, popup, drawer,
// part, section and `showOnly` hold it adds is filed under its registrations,
// and their disposal clears each activity and row tag it still holds. A
// session `onSessionRemoved` names leaves the store: its tabs', popups' and
// drawer's handles, its activities and its row tags, which sessions has already
// dropped.
export function sessionsPageView(
  exports: SessionsPageExports,
  consumer: Registrations,
  onSessionRemoved: (listener: (sessionId: string) => void) => Disposable,
): SessionsPageExports {
  const heldActivities = heldPairs((sessionId, sourceId) =>
    exports.setActivity(sessionId, sourceId, null),
  );
  const heldTags = heldPairs((sessionId, sourceId) =>
    exports.setRowTag(sessionId, sourceId, null),
  );
  consumer.track({
    dispose() {
      heldActivities.clear();
      heldTags.clear();
    },
  });
  // One store entry per session, so its tab, popup and drawer handles leave
  // together.
  const sessionHandles = new Map<string, Registrations & Disposable>();
  const handlesOf = (sessionId: string) => {
    const handles =
      sessionHandles.get(sessionId) ?? consumer.track(createRegistrations());
    sessionHandles.set(sessionId, handles);
    return handles;
  };
  consumer.track(
    onSessionRemoved((sessionId) => {
      sessionHandles.get(sessionId)?.dispose();
      sessionHandles.delete(sessionId);
      heldActivities.forget(sessionId);
      heldTags.forget(sessionId);
    }),
  );
  return {
    ...exports,
    addTab: (sessionId, tab) =>
      handlesOf(sessionId).track(exports.addTab(sessionId, tab)),
    addPopup: (sessionId, popup) =>
      handlesOf(sessionId).track(exports.addPopup(sessionId, popup)),
    addDrawer: (sessionId, drawer) =>
      handlesOf(sessionId).track(exports.addDrawer(sessionId, drawer)),
    addRowPart: (part) => consumer.track(exports.addRowPart(part)),
    addBarPart: (part) => consumer.track(exports.addBarPart(part)),
    addSection: (section) => consumer.track(exports.addSection(section)),
    showOnly: (sectionId) => consumer.track(exports.showOnly(sectionId)),
    setActivity(sessionId, sourceId, activity) {
      exports.setActivity(sessionId, sourceId, activity);
      heldActivities.note(sessionId, sourceId, activity !== null);
    },
    setRowTag(sessionId, sourceId, tag) {
      exports.setRowTag(sessionId, sourceId, tag);
      heldTags.note(sessionId, sourceId, tag !== null);
    },
  };
}
