import type { Clock, RandomHex } from '../../contracts/ambient';
import type { Paths } from '../../contracts/paths';
import {
  type AgentFormStore,
  autoAnsweredRecord,
  formQueries,
  isFinished,
  NO_KEPT_PAGES,
  openRecord,
  type SavedAgentForm,
  sentBackEntry,
  setReview,
} from './form-store';

// An AgentFormStore that writes nothing to disk: its forms and answers last
// only as long as the app runs. `paths` compares project folders.
export function createMemoryFormStore(
  clock: Clock,
  randomHex: RandomHex,
  paths: Paths,
): AgentFormStore {
  const records: SavedAgentForm[] = [];
  const stamp = (record: SavedAgentForm) => {
    record.updated = clock.now() / 1000;
  };
  return {
    load: () => Promise.resolve(),
    create: (
      owner,
      fingerprint,
      args,
      body,
      toolUseId,
      fields = {},
      atOnce = false,
      kept = NO_KEPT_PAGES,
    ) => {
      const record = openRecord(
        owner,
        fingerprint,
        args,
        body,
        toolUseId,
        fields,
        clock,
        randomHex,
        atOnce,
        kept,
      );
      records.push(record);
      return record;
    },
    createAutoAnswered: (
      owner,
      fingerprint,
      args,
      body,
      toolUseId,
      fields = {},
      kept = NO_KEPT_PAGES,
    ) => {
      const record = autoAnsweredRecord(
        openRecord(
          owner,
          fingerprint,
          args,
          body,
          toolUseId,
          fields,
          clock,
          randomHex,
          false,
          kept,
        ),
      );
      records.push(record);
      return record;
    },
    saveBody: (record, body) => {
      if (!isFinished(record)) {
        record.body = body;
        stamp(record);
      }
      return Promise.resolve();
    },
    holdAnswers: (record, body) => {
      if (!isFinished(record)) {
        record.body = body;
        record.answers_held_at = clock.now() / 1000;
        stamp(record);
      }
      return Promise.resolve();
    },
    finish: (
      record,
      outcome,
      body,
      answeredBy = 'user',
      rework = null,
      cancelledBy = null,
    ) => {
      record.body = body;
      record.outcome = outcome;
      record.answered_by = answeredBy;
      record.rework = rework;
      record.cancelled_by = cancelledBy;
      record.finished = clock.now() / 1000;
      record.answers_held_at = null;
      stamp(record);
    },
    markReturned: (record) => {
      record.returned = true;
      stamp(record);
    },
    markMessagePosted: (record) => {
      record.message_posted = true;
      stamp(record);
    },
    markShown: (record) => {
      if (!record.shown_to_user) {
        record.shown_to_user = true;
        stamp(record);
      }
    },
    sentBack: (record, body, callouts) => {
      record.sent_back.push(sentBackEntry(body, callouts, clock));
      record.answers_held_at = null;
      stamp(record);
    },
    reviewed: (record, review) => {
      setReview(record, review);
      stamp(record);
    },
    saveFields: (record, fields) => {
      record.fields = { ...record.fields, ...fields };
      stamp(record);
    },
    ...formQueries(() => records, paths),
    flushed: () => Promise.resolve(),
  };
}
