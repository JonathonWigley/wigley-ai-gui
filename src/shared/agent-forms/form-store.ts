import {
  type AgentFormAnsweredBy,
  type AgentFormCanceller,
  type AgentFormEndKind,
  type AgentFormOwnerInfo,
  type AgentFormReview,
  type AgentFormReviewAnswer,
  type AgentFormReviewItem,
  type AgentFormSettle,
  type PagePicture,
  type PagePictures,
  isReviewResearchOutcome,
  type ReviewResearch,
} from '../../contracts/agent-forms';
import type { Clock, RandomHex } from '../../contracts/ambient';
import { type Files, readIfPresent } from '../../contracts/files';
import type { PluginLog } from '../../contracts/log';
import type { Paths } from '../../contracts/paths';
import { errorText } from '../error-text';
import { isIndex, isJsonObject, isWholeNumber, type JsonObject } from '../json';
import { withPageCopies } from '../page-block';
import { createSerialQueue } from '../serial-queue';
import { type FormOwner, ownsForm, type PastIdClaims } from './form-owner';

// retro's backfill reaches back 90 days (scripts/factory/ledger.py STALE_DAYS).
export const RETENTION_SECONDS = 90 * 24 * 60 * 60;

export type SavedOutcome = 'open' | AgentFormEndKind;

// Whose form a file is: a restart hands back only the owner's own forms.
export type AgentFormOwnerRef = FormOwner &
  Pick<AgentFormOwnerInfo, 'projectDir'>;

// One return of a form's held answers to the user: `at` in epoch seconds,
// `body` the answers the user had submitted, `callouts` as the reviewing
// session sent them.
export interface SentBackAnswers {
  at: number;
  body: unknown;
  callouts: unknown;
}

// The last review of a held form: the items the reviewer passed on, the
// answers it gave itself (null for a pass) and its note.
export interface SavedReview {
  items: AgentFormReviewItem[];
  answers: AgentFormReviewAnswer[] | null;
  note: string | null;
}

// One form's file, for every agent form type. The field names are the saved
// form format retro reads: the shared fields below, then `fields` at the
// file's top level.
export interface SavedAgentForm {
  id: string;
  fingerprint: string;
  // The open tool's arguments as sent.
  args: unknown;
  // The answers as last saved; a file another version wrote may hold any shape.
  body: unknown;
  outcome: SavedOutcome;
  // A tool reply carried the finished answers.
  returned: boolean;
  // The service answered the form itself and showed none, so the answers are
  // not the user's.
  auto_answered: boolean;
  // Who gave the answers: `reviewer` for a form another session finished. A
  // file written before the field existed reads `user`.
  answered_by: AgentFormAnsweredBy;
  // The host session id of the session that last reviewed the form, and that
  // review; both null on a form no one reviewed, or a file written before the
  // fields existed.
  reviewed_by: string | null;
  review: SavedReview | null;
  // Each return of the user's held answers with the reviewer's callouts,
  // oldest first; the final answers stay in `body`. A file written before the
  // field existed reads `[]`.
  sent_back: SentBackAnswers[];
  // What the reviewer sent the form back with, as the form type gave it, on
  // a form whose outcome is `rework`; null on every other form, and in a file
  // written before the field existed.
  rework: unknown;
  // Who a `cancelForm` command ran as, and why; null on every other form, and
  // in a file written before the field existed.
  cancelled_by: AgentFormCanceller | null;
  session_id: string | null;
  row_id: string | null;
  project_dir: string | null;
  tool_use_id: string | null;
  // Epoch seconds.
  created: number;
  updated: number;
  // A call that returned at once opened the form. A file written before the
  // field existed reads false.
  at_once: boolean;
  // Epoch seconds the form finished; null while it is open, or in a file
  // written before the field existed.
  finished: number | null;
  // The approval message the user's submit made reached a turn of the
  // session. A file written before the field existed reads false.
  message_posted: boolean;
  // Epoch seconds the user submitted a form whose answers a review still
  // holds; null on every other form, and in a file written before the field
  // existed.
  answers_held_at: number | null;
  shown_to_user: boolean;
  // The form type's own fields, each written as a top-level key of the file
  // after the shared ones; a key named like a shared field is never written.
  // A file read back holds here every top-level key outside the shared ones.
  fields: Readonly<Record<string, unknown>>;
  // The copies of the page files its args name; `{}` in a file written before
  // the field existed.
  pages: SavedFormPages;
  // The pictures its live pages count through; `{}` when it took none, or in a
  // file written before the field existed.
  page_pictures: PagePictures;
}

// Each page file a form's html blocks name, by its path as written, with the
// full path of the form's own copy: the page as it was when the form was sent.
export type SavedFormPages = Readonly<Record<string, string>>;

// The folder inside a saved-form folder that holds the forms' page copies.
export const FORM_PAGES_FOLDER = 'pages';

// What a form keeps of the pages its html blocks show, all in
// `FORM_PAGES_FOLDER`.
export interface KeptFormPages {
  pages: SavedFormPages;
  pictures: PagePictures;
}

export const NO_KEPT_PAGES: KeptFormPages = { pages: {}, pictures: {} };

// The shared fields of a saved form file, in the order a file writes them:
// Python's dataclass order, so a file reads the same.
const SHARED_FIELDS = [
  'id',
  'fingerprint',
  'args',
  'body',
  'outcome',
  'returned',
  'auto_answered',
  'answered_by',
  'reviewed_by',
  'review',
  'sent_back',
  'rework',
  'cancelled_by',
  'session_id',
  'row_id',
  'project_dir',
  'tool_use_id',
  'created',
  'updated',
  'at_once',
  'finished',
  'message_posted',
  'answers_held_at',
  'shown_to_user',
  'pages',
  'page_pictures',
] as const satisfies readonly (keyof SavedAgentForm)[];

function isSharedField(key: string): boolean {
  return (SHARED_FIELDS as readonly string[]).includes(key);
}

export type FinishedSavedAgentForm = SavedAgentForm & {
  outcome: AgentFormEndKind;
};

// Where a form's answers are kept: every draft and every finish. The
// folder store (createFolderFormStore) keeps them on disk, so they outlive a
// deadline, the next form and an app restart; the memory store
// (createMemoryFormStore) keeps them in memory only. Every write changes the
// record at once and every read answers at once; the folder store's disk
// steps follow in call order.
export interface AgentFormStore {
  // Reads the folder into the index, starts watching it and prunes the forms
  // past retention, settling once the read and the prune have. Never rejects:
  // a failure is logged. A second call returns the first call's promise.
  load(): Promise<void>;
  // `fields` defaults to `{}`, `kept` to nothing; `atOnce`, saved as `at_once`, to
  // false.
  create(
    owner: AgentFormOwnerRef,
    fingerprint: string,
    args: unknown,
    body: unknown,
    toolUseId: string | null,
    fields?: Readonly<Record<string, unknown>>,
    atOnce?: boolean,
    kept?: KeptFormPages,
  ): SavedAgentForm;
  // A form the service answered itself, saved whole: submitted with `body`,
  // returned and auto-answered. A failed write is logged, never thrown.
  // `fields` defaults to `{}` and `kept` to nothing.
  createAutoAnswered(
    owner: AgentFormOwnerRef,
    fingerprint: string,
    args: unknown,
    body: unknown,
    toolUseId: string | null,
    fields?: Readonly<Record<string, unknown>>,
    kept?: KeptFormPages,
  ): SavedAgentForm;
  // A finished form keeps the body it finished with: a late draft is dropped
  // and the promise resolves. Rejects with an Error naming the form and the
  // disk's reason when the write fails.
  saveBody(record: SavedAgentForm, body: unknown): Promise<void>;
  // Saves `body` as the answers the user submitted and a review holds, with
  // `answers_held_at` stamped now; does nothing on a finished form. Rejects as
  // saveBody does.
  holdAnswers(record: SavedAgentForm, body: unknown): Promise<void>;
  // `answeredBy` defaults to `'user'`, `rework` and `cancelledBy` to null;
  // `finished` is stamped now.
  finish(
    record: SavedAgentForm,
    outcome: AgentFormEndKind,
    body: unknown,
    answeredBy?: AgentFormAnsweredBy,
    rework?: unknown,
    cancelledBy?: AgentFormCanceller | null,
  ): void;
  markReturned(record: SavedAgentForm): void;
  // Sets `message_posted`. A failed write is logged, never thrown.
  markMessagePosted(record: SavedAgentForm): void;
  markShown(record: SavedAgentForm): void;
  // Adds a return of the held answers `body` with `callouts` to `sent_back`,
  // stamped now. A failed write is logged, never thrown.
  sentBack(record: SavedAgentForm, body: unknown, callouts: unknown): void;
  // Sets `reviewed_by` and `review` from `review`, replacing an earlier
  // review. A failed write is logged, never thrown.
  reviewed(record: SavedAgentForm, review: AgentFormReview): void;
  // Merges `fields` over a finished form's fields and writes its file again.
  // A failed write is logged, never thrown.
  saveFields(
    record: SavedAgentForm,
    fields: Readonly<Record<string, unknown>>,
  ): void;
  // The newest by `updated` with this fingerprint, from any owner and in any
  // state but auto-answered: what a re-sent form is pre-filled from.
  newestFor(fingerprint: string): SavedAgentForm | null;
  // The newest submitted form with the fingerprint of `record`, finished before
  // `record` opened, from any owner and never auto-answered.
  lastSubmittedBefore(record: SavedAgentForm): SavedAgentForm | null;
  // `newestFor` among this owner's forms only: what a re-sent form keeps its
  // fields from.
  newestOwnedFor(
    owner: AgentFormOwnerRef,
    fingerprint: string,
    claims: PastIdClaims,
  ): SavedAgentForm | null;
  // Every form the store holds, in any state.
  all(): readonly SavedAgentForm[];
  // The finished forms of this owner that no tool reply has carried, oldest
  // first by `finishedAt`, passing over the forms whose ids are in
  // `excluding`.
  unreturnedFinished(
    owner: AgentFormOwnerRef,
    excluding: ReadonlySet<string>,
    claims: PastIdClaims,
  ): FinishedSavedAgentForm[];
  // This owner's form with this id, in any state; null for none.
  ownedForm(
    owner: AgentFormOwnerRef,
    formId: string,
    claims: PastIdClaims,
  ): SavedAgentForm | null;
  // This owner's forms still open, oldest first by `created`, passing over
  // each that a newer form of this owner with its fingerprint, in any state,
  // replaced.
  openOwned(owner: AgentFormOwnerRef, claims: PastIdClaims): SavedAgentForm[];
  // The args of the newest forms by `updated` that were not auto-answered,
  // newest first: one per fingerprint, at most `limit`.
  recentArgs(limit: number): unknown[];
  // Settles once every disk step queued before the call has settled.
  flushed(): Promise<void>;
}

const FORM_FILE_SUFFIX = '.json';
// What a crash between the write and the rename leaves behind: a legacy
// `<id>.json.tmp`, or the `Files` temp `.<id>.json.<8 hex>.tmp`.
const TEMPORARY_FILE_SUFFIX = '.tmp';

export function isFinished(
  record: SavedAgentForm,
): record is FinishedSavedAgentForm {
  return record.outcome !== 'open';
}

// When the form finished: `updated` for a file written before `finished`
// existed, since every write re-stamps `updated`.
export function finishedAt(record: SavedAgentForm): number {
  return record.finished ?? record.updated;
}

// With no session id the project folder decides, compared as the same path;
// with neither, nothing is anyone's, so one session never gets another's
// answers.
function isOwnedBy(
  record: SavedAgentForm,
  owner: AgentFormOwnerRef,
  claims: PastIdClaims,
  paths: Paths,
): boolean {
  if (owner.sessionId !== null) {
    return ownsForm(owner, record, claims);
  }
  if (owner.projectDir === null) {
    return false;
  }
  return (
    record.session_id === null &&
    record.project_dir !== null &&
    paths.samePath(record.project_dir, owner.projectDir)
  );
}

export function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

// The canceller a file holds; null for a value of any other shape.
function cancellerFrom(value: unknown): AgentFormCanceller | null {
  if (!isJsonObject(value) || typeof value.reason !== 'string') {
    return null;
  }
  const { by, reason } = value;
  return by === null || typeof by === 'string' ? { by, reason } : null;
}

function numberOrZero(value: unknown): number {
  return typeof value === 'number' ? value : 0;
}

function isSavedOutcome(value: unknown): value is SavedOutcome {
  return (
    value === 'open' ||
    value === 'submitted' ||
    value === 'cancelled' ||
    value === 'rework'
  );
}

// The returns a file lists, dropping any entry that is not an object; `[]`
// when it lists none.
function sentBackFrom(value: unknown): SentBackAnswers[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(isJsonObject).map((entry) => ({
    at: numberOrZero(entry.at),
    body: entry.body,
    callouts: entry.callouts,
  }));
}

// The review items a file lists, dropping each entry that is not an object
// with a string `kind` and an `index` of 1 or more, and each optional field of
// the wrong type, a `recommend` below 1 included, as `pass_round` refuses it.
function reviewItemsFrom(items: readonly unknown[]): AgentFormReviewItem[] {
  return items.filter(isJsonObject).flatMap((entry) => {
    const { kind, index, recommend, rationale } = entry;
    const settle = settleFrom(entry.settle);
    const research = reviewResearchFrom(entry.research);
    const action = entry.recommend_action;
    if (typeof kind !== 'string' || !isIndex(index)) {
      return [];
    }
    return [
      {
        kind,
        index,
        ...(isIndex(recommend) ? { recommend } : {}),
        ...(typeof rationale === 'string' ? { rationale } : {}),
        ...(typeof action === 'string' ? { recommend_action: action } : {}),
        ...(settle === null ? {} : { settle }),
        ...(research === null ? {} : { research }),
      },
    ];
  });
}

function isTextList(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((entry) => typeof entry === 'string')
  );
}

// A review item's or answer's research: null unless it is an object whose
// `searches` and `findings` are lists of strings and whose `outcome` is one
// of REVIEW_RESEARCH_OUTCOMES.
function reviewResearchFrom(value: unknown): ReviewResearch | null {
  if (!isJsonObject(value)) {
    return null;
  }
  const { searches, findings, outcome } = value;
  const isWellFormed =
    isTextList(searches) &&
    isTextList(findings) &&
    isReviewResearchOutcome(outcome);
  if (!isWellFormed) {
    return null;
  }
  return { searches, findings, outcome };
}

// A review item's settle: null unless it is an object with an integer
// `choice` of 0 or more and a string `cite`; an `action` that is not a string
// is dropped, and a `reason` that is not a string reads as '', as a settle
// saved before `reason` existed does.
function settleFrom(value: unknown): AgentFormSettle | null {
  if (!isJsonObject(value)) {
    return null;
  }
  const { choice, action, cite, reason } = value;
  if (!isWholeNumber(choice) || typeof cite !== 'string') {
    return null;
  }
  return {
    choice,
    ...(typeof action === 'string' ? { action } : {}),
    cite,
    reason: typeof reason === 'string' ? reason : '',
  };
}

// The reviewer's answers a file lists, dropping each entry that is not an
// object with a string `kind`, an `index` of 1 or more and an object `entry`,
// and each research of the wrong shape; null when they are not a list.
function reviewAnswersFrom(value: unknown): AgentFormReviewAnswer[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  return value.filter(isJsonObject).flatMap((answer) => {
    const { kind, index, entry } = answer;
    if (typeof kind !== 'string' || !isIndex(index) || !isJsonObject(entry)) {
      return [];
    }
    const research = reviewResearchFrom(answer.research);
    return [{ kind, index, entry, ...(research === null ? {} : { research }) }];
  });
}

// The review a file holds; null when it is not an object with an `items` list.
function reviewFrom(value: unknown): SavedReview | null {
  if (!isJsonObject(value) || !Array.isArray(value.items)) {
    return null;
  }
  return {
    items: reviewItemsFrom(value.items),
    answers: reviewAnswersFrom(value.answers),
    note: stringOrNull(value.note),
  };
}

// Sets the record's `reviewed_by` and `review` from `review`, copying its
// lists so the record owns them.
export function setReview(
  record: SavedAgentForm,
  review: AgentFormReview,
): void {
  record.reviewed_by = review.reviewedBy;
  record.review = {
    items: [...review.items],
    answers: review.answers === null ? null : [...review.answers],
    note: review.note,
  };
}

// A new entry for `sent_back`, stamped now by `clock`.
export function sentBackEntry(
  body: unknown,
  callouts: unknown,
  clock: Clock,
): SentBackAnswers {
  return { at: clock.now() / 1000, body, callouts };
}

// The top-level keys of `data` outside the shared fields.
function ownFieldsOf(data: JsonObject): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(data).filter(([key]) => !isSharedField(key)),
  );
}

// The `pages` of a saved form's JSON; none when it holds no such field.
export function savedPagesFrom(value: unknown): SavedFormPages {
  return isJsonObject(value)
    ? Object.fromEntries(
        Object.entries(value).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      )
    : {};
}

// The `page_pictures` of a saved form's JSON; none when it holds no such field.
function pagePicturesFrom(value: unknown): PagePictures {
  return isJsonObject(value)
    ? Object.fromEntries(
        Object.entries(value).map(([key, pictures]) => [
          key,
          Array.isArray(pictures) ? pictures.filter(isPagePicture) : [],
        ]),
      )
    : {};
}

function isPagePicture(value: unknown): value is PagePicture {
  return (
    isJsonObject(value) &&
    typeof value.path === 'string' &&
    typeof value.alt === 'string' &&
    typeof value.isReference === 'boolean'
  );
}

// Reads the shared fields this version knows and keeps every other top-level
// key as `fields`, so a field a newer version added never hides a file from
// this one and survives this one's rewrite.
function savedFormFrom(data: unknown): SavedAgentForm | null {
  if (!isJsonObject(data)) {
    return null;
  }
  const outcome = data.outcome ?? 'open';
  const hasIdentity =
    typeof data.id === 'string' &&
    typeof data.fingerprint === 'string' &&
    Object.hasOwn(data, 'args') &&
    Object.hasOwn(data, 'body');
  if (!hasIdentity || !isSavedOutcome(outcome)) {
    return null;
  }
  return {
    id: data.id as string,
    fingerprint: data.fingerprint as string,
    args: data.args,
    body: data.body,
    outcome,
    returned: data.returned === true,
    auto_answered: data.auto_answered === true,
    answered_by: data.answered_by === 'reviewer' ? 'reviewer' : 'user',
    reviewed_by: stringOrNull(data.reviewed_by),
    review: reviewFrom(data.review),
    sent_back: sentBackFrom(data.sent_back),
    rework: data.rework ?? null,
    cancelled_by: cancellerFrom(data.cancelled_by),
    session_id: stringOrNull(data.session_id),
    row_id: stringOrNull(data.row_id),
    project_dir: stringOrNull(data.project_dir),
    tool_use_id: stringOrNull(data.tool_use_id),
    created: numberOrZero(data.created),
    updated: numberOrZero(data.updated),
    at_once: data.at_once === true,
    finished: typeof data.finished === 'number' ? data.finished : null,
    message_posted: data.message_posted === true,
    answers_held_at:
      typeof data.answers_held_at === 'number' ? data.answers_held_at : null,
    shown_to_user: data.shown_to_user === true,
    fields: ownFieldsOf(data),
    pages: savedPagesFrom(data.pages),
    page_pictures: pagePicturesFrom(data.page_pictures),
  };
}

// The record as its file's JSON: the shared fields in their file order, then
// each of `fields` whose key is not a shared field's.
export function savedFormJson(record: SavedAgentForm): Record<string, unknown> {
  const json: Record<string, unknown> = {};
  for (const key of SHARED_FIELDS) {
    json[key] = record[key];
  }
  for (const [key, value] of Object.entries(record.fields)) {
    if (!isSharedField(key)) {
      json[key] = value;
    }
  }
  return json;
}

// Whether `name`, an entry of the folder, is a form file: `<id>.json`, never a
// dotfile such as a `Files` temp file.
function isFormFileName(name: string): boolean {
  return name.endsWith(FORM_FILE_SUFFIX) && !name.startsWith('.');
}

// The form `text` holds; null when it does not parse or holds no form.
function parsedForm(text: string): SavedAgentForm | null {
  try {
    return savedFormFrom(JSON.parse(text));
  } catch {
    return null;
  }
}

function newestUpdated<T extends SavedAgentForm>(records: T[]): T | null {
  let newest: T | null = null;
  for (const record of records) {
    if (newest === null || record.updated > newest.updated) {
      newest = record;
    }
  }
  return newest;
}

function recentArgsOf(records: SavedAgentForm[], limit: number): unknown[] {
  const newestFirst = records
    .filter((record) => !record.auto_answered)
    .toSorted((a, b) => b.updated - a.updated);
  const seenFingerprints = new Set<string>();
  const args: unknown[] = [];
  for (const record of newestFirst) {
    if (args.length >= limit) {
      break;
    }
    if (!seenFingerprints.has(record.fingerprint)) {
      seenFingerprints.add(record.fingerprint);
      args.push(withPageCopies(record.args, record.pages));
    }
  }
  return args;
}

// The store's reads, answered over every form `readAll` returns; `paths`
// compares project folders.
export function formQueries(
  readAll: () => SavedAgentForm[],
  paths: Paths,
): Pick<
  AgentFormStore,
  | 'newestFor'
  | 'lastSubmittedBefore'
  | 'newestOwnedFor'
  | 'all'
  | 'unreturnedFinished'
  | 'ownedForm'
  | 'openOwned'
  | 'recentArgs'
> {
  const isPrefillSource = (record: SavedAgentForm, fingerprint: string) =>
    record.fingerprint === fingerprint && !record.auto_answered;
  return {
    newestFor: (fingerprint) =>
      newestUpdated(
        readAll().filter((record) => isPrefillSource(record, fingerprint)),
      ),
    lastSubmittedBefore: ({ fingerprint, created }) =>
      readAll()
        .filter(
          (record) =>
            isPrefillSource(record, fingerprint) &&
            record.outcome === 'submitted' &&
            finishedAt(record) <= created,
        )
        .toSorted((a, b) => finishedAt(a) - finishedAt(b))
        .at(-1) ?? null,
    newestOwnedFor: (owner, fingerprint, claims) =>
      newestUpdated(
        readAll().filter(
          (record) =>
            isPrefillSource(record, fingerprint) &&
            isOwnedBy(record, owner, claims, paths),
        ),
      ),
    all: () => [...readAll()],
    unreturnedFinished: (owner, excluding, claims) =>
      readAll()
        .filter(
          (record): record is FinishedSavedAgentForm =>
            isFinished(record) &&
            !record.returned &&
            isOwnedBy(record, owner, claims, paths) &&
            !excluding.has(record.id),
        )
        .toSorted((a, b) => finishedAt(a) - finishedAt(b)),
    ownedForm: (owner, formId, claims) =>
      readAll().find(
        (record) =>
          record.id === formId && isOwnedBy(record, owner, claims, paths),
      ) ?? null,
    openOwned: (owner, claims) => {
      const owned = readAll()
        .filter((record) => isOwnedBy(record, owner, claims, paths))
        .toSorted((a, b) => a.created - b.created);
      const newest = new Map(
        owned.map((record) => [record.fingerprint, record]),
      );
      return owned.filter(
        (record) =>
          record.outcome === 'open' &&
          newest.get(record.fingerprint) === record,
      );
    },
    recentArgs: (limit) => recentArgsOf(readAll(), limit),
  };
}

// A new open form's record, stamped now, with an `<epoch seconds>-<hex>` id.
export function openRecord(
  owner: AgentFormOwnerRef,
  fingerprint: string,
  args: unknown,
  body: unknown,
  toolUseId: string | null,
  fields: Readonly<Record<string, unknown>>,
  clock: Clock,
  randomHex: RandomHex,
  atOnce = false,
  kept: KeptFormPages = NO_KEPT_PAGES,
): SavedAgentForm {
  const now = clock.now() / 1000;
  return {
    id: `${Math.floor(now)}-${randomHex()}`,
    fingerprint,
    args,
    body: body ?? {},
    outcome: 'open',
    returned: false,
    auto_answered: false,
    answered_by: 'user',
    reviewed_by: null,
    review: null,
    sent_back: [],
    rework: null,
    cancelled_by: null,
    session_id: owner.sessionId,
    row_id: owner.rowId,
    project_dir: owner.projectDir,
    tool_use_id: toolUseId,
    created: now,
    updated: now,
    at_once: atOnce,
    finished: null,
    message_posted: false,
    answers_held_at: null,
    shown_to_user: false,
    fields,
    pages: kept.pages,
    page_pictures: kept.pictures,
  };
}

// A new open form's record as one the service answered itself, submitted
// with the record's body and already returned.
export function autoAnsweredRecord(record: SavedAgentForm): SavedAgentForm {
  return {
    ...record,
    outcome: 'submitted',
    returned: true,
    auto_answered: true,
    finished: record.created,
  };
}

// The saved-form folder `dir`, read and written through `files`; `log` takes
// its lines. Every read answers from an index of the folder's forms, which
// `load` fills and a watch of the folder keeps current. Every write changes
// the record and the index at once and queues the disk write; every disk
// step (write, scan, re-read, prune) runs in one queue in call order. A
// failed write is logged and never thrown, since losing the copy must not
// cost the live form — except a draft's, which saveBody rejects with so the
// page can show it unsaved — and the index keeps the record. A file that does
// not parse is skipped.
export function createFolderFormStore(deps: {
  files: Files;
  dir: string;
  clock: Clock;
  randomHex: RandomHex;
  paths: Paths;
  log: PluginLog;
}): AgentFormStore {
  const { files, dir, clock, randomHex, paths, log } = deps;
  const index = new Map<string, SavedAgentForm>();
  const queue = createSerialQueue();
  // Writes queued and not yet settled, per id, and the ids whose last write
  // failed: a file missing for either is the disk lagging the index.
  const queuedWrites = new Map<string, number>();
  const failedWrites = new Set<string>();
  let loading: Promise<void> | null = null;
  let isRescanQueued = false;

  const fileOf = (name: string) => paths.join(dir, name);
  const idOf = (name: string) => name.slice(0, -FORM_FILE_SUFFIX.length);
  const isAheadOfDisk = (id: string) =>
    (queuedWrites.get(id) ?? 0) > 0 || failedWrites.has(id);
  const dropUnlessAheadOfDisk = (id: string) => {
    if (!isAheadOfDisk(id)) {
      index.delete(id);
    }
  };

  // Stamps the record, indexes it and queues its write, which settles the
  // promise returned.
  const save = (record: SavedAgentForm): Promise<void> => {
    record.updated = clock.now() / 1000;
    index.set(record.id, record);
    const { id } = record;
    const text = JSON.stringify(savedFormJson(record));
    queuedWrites.set(id, (queuedWrites.get(id) ?? 0) + 1);
    return queue.run(async () => {
      try {
        await files.write(fileOf(`${id}${FORM_FILE_SUFFIX}`), text);
        failedWrites.delete(id);
      } catch (error) {
        failedWrites.add(id);
        throw new Error(`could not save form ${id}: ${errorText(error)}`, {
          cause: error,
        });
      } finally {
        queuedWrites.set(id, (queuedWrites.get(id) ?? 1) - 1);
      }
    });
  };
  const saveOrLog = (record: SavedAgentForm) => {
    save(record).catch((error: unknown) => log(errorText(error)));
  };

  // Reads the form file `name` into the index: a newer copy replaces the
  // entry, an older or equal one keeps it, and a missing or corrupt file
  // drops it. Returns the id the file holds, or null when it holds none.
  const merge = async (name: string): Promise<string | null> => {
    let text: string | null;
    try {
      text = await readIfPresent(files, fileOf(name));
    } catch (error) {
      log(`could not read ${name}: ${errorText(error)}`);
      return idOf(name);
    }
    const record = text === null ? null : parsedForm(text);
    if (record === null) {
      dropUnlessAheadOfDisk(idOf(name));
      return null;
    }
    const entry = index.get(record.id);
    if (entry === undefined || record.updated > entry.updated) {
      index.set(record.id, record);
    }
    return record.id;
  };

  // Lists the folder, merges every form file and drops each entry whose file
  // is gone.
  const scan = async () => {
    let names: string[];
    try {
      names = (await files.list(dir))
        .filter((entry) => entry.kind === 'file')
        .map((entry) => entry.path);
    } catch (error) {
      log(`could not list ${dir}: ${errorText(error)}`);
      return;
    }
    const found = new Set<string>();
    for (const name of names.filter(isFormFileName)) {
      const id = await merge(name);
      if (id !== null) {
        found.add(id);
      }
    }
    // Deleting the entry iterated now is safe in a Map.
    for (const id of index.keys()) {
      if (!found.has(id)) {
        dropUnlessAheadOfDisk(id);
      }
    }
  };

  // Deletes every form file, and any temp file a crash left, last written more
  // than RETENTION_SECONDS ago.
  const prune = async () => {
    const cutoffMs = clock.now() - RETENTION_SECONDS * 1000;
    let names: string[];
    try {
      names = (await files.list(dir)).map((entry) => entry.path);
    } catch (error) {
      log(`could not list ${dir}: ${errorText(error)}`);
      return;
    }
    const prunable = names.filter(
      (name) =>
        name.endsWith(FORM_FILE_SUFFIX) || name.endsWith(TEMPORARY_FILE_SUFFIX),
    );
    for (const name of prunable) {
      try {
        if ((await files.modified(fileOf(name))) < cutoffMs) {
          await files.deleteFile(fileOf(name));
          if (isFormFileName(name)) {
            dropUnlessAheadOfDisk(idOf(name));
          }
        }
      } catch (error) {
        log(`could not prune ${name}: ${errorText(error)}`);
      }
    }
  };

  // Deletes every page copy no form names, last written more than
  // RETENTION_SECONDS ago, so one another form reuses stays.
  const prunePages = async () => {
    const cutoffMs = clock.now() - RETENTION_SECONDS * 1000;
    const folder = paths.join(dir, FORM_PAGES_FOLDER);
    const kept = new Set(
      [...index.values()].flatMap((record) =>
        [
          ...Object.values(record.pages),
          ...Object.values(record.page_pictures).flatMap((pictures) =>
            pictures.map((picture) => picture.path),
          ),
        ].map((file) => paths.base(file)),
      ),
    );
    try {
      for (const { path: name } of await files.list(folder)) {
        const copy = paths.join(folder, name);
        if (!kept.has(name) && (await files.modified(copy)) < cutoffMs) {
          await files.deleteFile(copy);
        }
      }
    } catch (error) {
      log(`could not prune ${folder}: ${errorText(error)}`);
    }
  };

  const rescan = () => {
    if (isRescanQueued) {
      return;
    }
    isRescanQueued = true;
    void queue.run(async () => {
      isRescanQueued = false;
      await scan();
    });
  };

  const startLoad = async () => {
    try {
      files.watch(
        dir,
        (name) => {
          if (isFormFileName(name)) {
            void queue.run(() => merge(name));
          }
        },
        {
          recursive: false,
          onMissed: rescan,
          onError: (error) =>
            log(`form folder watch failed: ${errorText(error)}`),
        },
      );
    } catch (error) {
      log(`form folder not watched: ${errorText(error)}`);
    }
    await queue.run(scan);
    await queue.run(prune);
    await queue.run(prunePages);
  };

  return {
    load: () => {
      loading ??= startLoad();
      return loading;
    },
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
      saveOrLog(record);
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
      saveOrLog(record);
      return record;
    },
    saveBody: (record, body) => {
      if (isFinished(record)) {
        return Promise.resolve();
      }
      record.body = body;
      return save(record);
    },
    holdAnswers: (record, body) => {
      if (isFinished(record)) {
        return Promise.resolve();
      }
      record.body = body;
      record.answers_held_at = clock.now() / 1000;
      return save(record);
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
      saveOrLog(record);
    },
    markReturned: (record) => {
      record.returned = true;
      saveOrLog(record);
    },
    markShown: (record) => {
      if (!record.shown_to_user) {
        record.shown_to_user = true;
        saveOrLog(record);
      }
    },
    markMessagePosted: (record) => {
      record.message_posted = true;
      saveOrLog(record);
    },
    sentBack: (record, body, callouts) => {
      record.sent_back.push(sentBackEntry(body, callouts, clock));
      record.answers_held_at = null;
      saveOrLog(record);
    },
    reviewed: (record, review) => {
      setReview(record, review);
      saveOrLog(record);
    },
    saveFields: (record, fields) => {
      record.fields = { ...record.fields, ...fields };
      saveOrLog(record);
    },
    ...formQueries(() => [...index.values()], paths),
    flushed: () => queue.settled(),
  };
}
