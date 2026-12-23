import type {
  AgentFormAnsweredBy,
  AgentFormOpenContext,
  AgentFormPayloadContext,
  AgentFormType,
} from '../../contracts/agent-forms';
import { isJsonObject, isStringArray } from '../json';

// The form type the shared lifecycle's tests run on: a heading and a list of
// items, answered with one note. The fields hooks' tests add `marks` from the
// file's fields, and a body keeps its `picks` only on a form showing marks.

export const TEST_FORM_ERROR_NAME = 'TestFormError';

export interface TestForm {
  heading: string;
  items: string[];
  marks?: unknown;
}

export interface TestBody {
  note: string;
  picks?: unknown[];
}

export interface TestPayload {
  outcome: string;
  heading: string;
  note: string;
  earlier_heading?: string;
  notShown?: true;
  blockingHeading?: string | null;
  // Present only on answers the reviewer gave.
  answeredBy?: 'reviewer';
  // From the payload context, on every payload that names a form.
  formId?: string;
  finishedWaiting?: number;
  // From the payload context, only on a form a `cancelForm` command ended.
  cancelledBy?: { by: string | null; reason: string };
  // Set only by a test type that reports its submit message posted.
  messagePosted?: boolean;
  // Present only on a form the reviewer sent back.
  rework?: unknown;
}

export function testFormError(message: string): Error {
  const error = new Error(message);
  error.name = TEST_FORM_ERROR_NAME;
  return error;
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function parseTestForm(args: unknown): TestForm {
  const fields = isJsonObject(args) ? args : {};
  if (!isNonBlankString(fields.heading)) {
    throw testFormError('heading must be a non-blank string');
  }
  const items = fields.items;
  if (!isStringArray(items) || items.length === 0) {
    throw testFormError('items must be a non-empty array of strings');
  }
  return { heading: fields.heading, items };
}

function testPayload(
  form: TestForm,
  outcome: string,
  body: TestBody,
  answeredBy: AgentFormAnsweredBy,
  context: AgentFormPayloadContext,
): TestPayload {
  const payload: TestPayload = {
    outcome,
    heading: form.heading,
    note: body.note,
    formId: context.formId,
    finishedWaiting: context.finishedWaiting,
    ...(context.cancelledBy === undefined
      ? {}
      : { cancelledBy: context.cancelledBy }),
  };
  return answeredBy === 'reviewer' ? { ...payload, answeredBy } : payload;
}

export const TEST_FORM_TYPE: AgentFormType<TestForm, TestBody, TestPayload> = {
  openTool: 'open_form',
  collectTool: 'collect_last_form',
  noun: 'form',
  plugin: 'test-form',
  takesRoundIds: true,
  // The prefix shows a test that the shared code words an args error with
  // this text, not the error's message.
  argsErrorText: (error) =>
    error instanceof Error && error.name === TEST_FORM_ERROR_NAME
      ? `Bad form: ${error.message}`
      : null,
  parse: parseTestForm,
  // A re-send under a reworded heading matches, as a round's does.
  fingerprint: (form) => form.items.join('\n'),
  heading: (form) => form.heading,
  savedHeading: (args) => {
    const heading = isJsonObject(args) ? args.heading : undefined;
    return isNonBlankString(heading) ? heading : null;
  },
  readBody: (form, raw) => {
    const fields = isJsonObject(raw) ? raw : {};
    const note = typeof fields.note === 'string' ? fields.note : '';
    const keepsPicks = form.marks !== undefined && Array.isArray(fields.picks);
    return keepsPicks ? { note, picks: fields.picks as unknown[] } : { note };
  },
  // The prefix shows a test which `finished` the service passed.
  prefill: (_form, saved, finished) => ({
    ...saved,
    note: finished ? `finished: ${saved.note}` : saved.note,
  }),
  payload: (form, outcome, body, _messagePosted, answeredBy, context) =>
    testPayload(form, outcome, body, answeredBy, context),
  handedBackPayload: (
    form,
    outcome,
    body,
    _messagePosted,
    answeredBy,
    context,
  ) => ({
    ...testPayload(form, outcome, body, answeredBy, context),
    earlier_heading: form.heading,
  }),
  reworkPayload: (form, rework, context) => ({
    outcome: 'rework',
    heading: form.heading,
    note: '',
    rework,
    formId: context.formId,
  }),
  noFormPayload: () => ({ outcome: 'no_form', heading: '', note: '' }),
  notShownPayload: (form, blockingHeading) => ({
    outcome: 'draft',
    heading: form.heading,
    note: '',
    notShown: true,
    blockingHeading,
  }),
};

type FieldsHooks = Required<
  Pick<
    AgentFormType<TestForm, TestBody, TestPayload>,
    'openFields' | 'shownForm' | 'fieldsAfterSave'
  >
>;

// Each call the fields hooks of `recordingFieldsHooks` got, in call order.
export interface FieldsHookCalls {
  openFields: AgentFormOpenContext<TestBody>[];
  shownForm: Readonly<Record<string, unknown>>[];
  fieldsAfterSave: {
    body: TestBody;
    fields: Readonly<Record<string, unknown>>;
    nowSeconds: number;
  }[];
}

// Fields hooks that record their calls: `openFields` gives `{ marks:
// ['drawn'] }`, `shownForm` copies `fields.marks` onto the form, and
// `fieldsAfterSave` adds `saved_note`, the body's note.
export function recordingFieldsHooks(): {
  hooks: FieldsHooks;
  calls: FieldsHookCalls;
} {
  const calls: FieldsHookCalls = {
    openFields: [],
    shownForm: [],
    fieldsAfterSave: [],
  };
  const hooks: FieldsHooks = {
    openFields: (_form, context) => {
      calls.openFields.push(context);
      return { marks: ['drawn'] };
    },
    shownForm: (form, fields) => {
      calls.shownForm.push(fields);
      return fields.marks === undefined
        ? form
        : { ...form, marks: fields.marks };
    },
    fieldsAfterSave: (_form, body, fields, nowSeconds) => {
      calls.fieldsAfterSave.push({ body, fields, nowSeconds });
      return { ...fields, saved_note: body.note };
    },
  };
  return { hooks, calls };
}
