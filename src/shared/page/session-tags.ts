import type { RowEmphasis } from '../../contracts/contributions';
import type { TagTone } from '../../contracts/tag-tone';

// A tag a plugin puts on a session: its text, tone and, on a row, its emphasis.
export interface SessionTag {
  text: string;
  tone: TagTone;
  emphasis?: RowEmphasis;
}

// Every session's tags, one per source: sessions' row tags and chat's hub
// header tags. A session lists its tags in the order each source first set a
// non-null tag in this store's life, a later set never reordering them, or
// as `order` placed them. `set` stores or, for null, removes the source's tag
// and returns whether the session's tags changed, false for an equal tag (same
// text, tone and emphasis); a session needs nothing drawn to hold tags.
// `order` places the sources together in the given order, at the place of the
// first of them already placed, else last, as if each had set a tag there, and
// returns whether that moved any. `forget` drops all of the session's tags.
export interface SessionTags {
  set(sessionId: string, sourceId: string, tag: SessionTag | null): boolean;
  order(sourceIds: readonly string[]): boolean;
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
      if (
        before?.text === tag.text &&
        before.tone === tag.tone &&
        before.emphasis === tag.emphasis
      ) {
        return false;
      }
      if (!sourceOrder.includes(sourceId)) {
        sourceOrder.push(sourceId);
      }
      held.set(
        sourceId,
        tag.emphasis === undefined
          ? { text: tag.text, tone: tag.tone }
          : { text: tag.text, tone: tag.tone, emphasis: tag.emphasis },
      );
      tags.set(sessionId, held);
      return true;
    },
    order(given) {
      const sourceIds = [...new Set(given)];
      const before = sourceOrder.join('\n');
      const first = sourceOrder.findIndex((id) => sourceIds.includes(id));
      const rest = sourceOrder.filter((id) => !sourceIds.includes(id));
      const at =
        first === -1
          ? rest.length
          : sourceOrder.slice(0, first).filter((id) => !sourceIds.includes(id))
              .length;
      rest.splice(at, 0, ...sourceIds);
      sourceOrder.splice(0, sourceOrder.length, ...rest);
      return sourceOrder.join('\n') !== before;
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
