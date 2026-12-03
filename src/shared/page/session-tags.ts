import type { TagTone } from '../../contracts/tag-tone';

// A tag a plugin puts on a session: its text and tone.
export interface SessionTag {
  text: string;
  tone: TagTone;
}

// Every session's tags, one per source: sessions' row tags and chat's hub
// header tags. A session lists its tags in the order each source first set a
// non-null tag in this store's life, a later set never reordering them. `set`
// stores or, for null, removes the source's tag and returns whether the
// session's tags changed, false for an equal tag (same text and tone); a
// session needs nothing drawn to hold tags. `forget` drops all of the
// session's tags.
export interface SessionTags {
  set(sessionId: string, sourceId: string, tag: SessionTag | null): boolean;
  tagsOf(sessionId: string): readonly SessionTag[];
  forget(sessionId: string): void;
}

const NO_TAGS: readonly SessionTag[] = [];

export function createSessionTags(): SessionTags {
  // Every source in the order it first set a non-null tag.
  const sourceOrder: string[] = [];
  const tags = new Map<string, Map<string, SessionTag>>();
  return {
    set(sessionId, sourceId, tag) {
      const held = tags.get(sessionId) ?? new Map<string, SessionTag>();
      const before = held.get(sourceId);
      if (tag === null) {
        held.delete(sourceId);
        if (held.size === 0) {
          tags.delete(sessionId);
        }
        return before !== undefined;
      }
      if (before?.text === tag.text && before.tone === tag.tone) {
        return false;
      }
      if (!sourceOrder.includes(sourceId)) {
        sourceOrder.push(sourceId);
      }
      held.set(sourceId, { text: tag.text, tone: tag.tone });
      tags.set(sessionId, held);
      return true;
    },
    tagsOf(sessionId) {
      const held = tags.get(sessionId);
      if (held === undefined) {
        return NO_TAGS;
      }
      return sourceOrder.flatMap((sourceId) => held.get(sourceId) ?? []);
    },
    forget(sessionId) {
      tags.delete(sessionId);
    },
  };
}
