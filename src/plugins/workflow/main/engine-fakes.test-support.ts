import type { FeatureKey } from '../../../contracts/contributions';
import { coreAgentHarnessesSlot } from '../../../contracts/core-state';
import { harnessInfo } from '../../../shared/agent-harness-registry.test-support';
import {
  fakeDependency,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import { createSlotStore } from '../../../shared/state/slot-store';
import { chatMainKey } from '../../chat/contract';
import {
  type ContributionsMainExports,
  contributionsMainKey,
  type Strategy,
} from '../../contributions/contract';
import { type FormsMainExports, formsMainKey } from '../../forms/contract';
import {
  type MailboxMainExports,
  mailboxMainKey,
  type Receipt,
  type RowMail,
  type SendRequest,
} from '../../mailbox/contract';
import {
  type SessionsMainExports,
  sessionsMainKey,
} from '../../sessions/contract';
import { type WorkflowMainExports, workflowMainKey } from '../contract';
import { workflowMainPart } from './start';

// Sessions for a harness's parts: every contribution taken and disposable, and
// no session presented by another.
export const FAKE_SESSIONS = fakeDependency(
  sessionsMainKey,
  (consumer) =>
    ({
      contributeTools: () => consumer.track({ dispose: () => undefined }),
      addHookHandler: () => consumer.track({ dispose: () => undefined }),
      label: () => null,
      turnRoleOf: () => 'work',
      presenterOf: () => null,
      onPresenterChanged: () => consumer.track({ dispose: () => undefined }),
    }) as unknown as SessionsMainExports,
);

export function rowMail(id: number, receipts: readonly Receipt[] = []) {
  return { message: { id }, receipts } as RowMail;
}

// A mailbox a test drives: `sent` holds each request in order, and `onSend`'s
// listener runs as each is taken. Each send resolves with the next id from 1
// and the receipts `resolveWith` set, or with `refusal` while one is set; while
// `hold` is up, a send settles only once its release runs. `messagesOf` answers
// what `storeMail` set, else each sent request with no receipt.
export function fakeMailbox() {
  const sent: SendRequest[] = [];
  let nextId = 1;
  let refusal: string | null = null;
  let receipts: readonly Receipt[] = [];
  let held: Promise<void> | null = null;
  let sendListener: (request: SendRequest) => void = () => undefined;
  let stored: () => Promise<readonly RowMail[]> = async () =>
    sent.map((_request, index) => rowMail(index + 1));
  const exports: Pick<MailboxMainExports, 'send' | 'messagesOf'> = {
    messagesOf: () => stored(),
    send: async (request) => {
      sent.push(request);
      sendListener(request);
      if (held !== null) {
        await held;
      }
      if (refusal !== null) {
        return { ok: false, refusal };
      }
      const id = nextId;
      nextId += 1;
      return { ok: true, id, receipts: Promise.resolve(receipts) };
    },
  };
  return {
    exports,
    sent,
    refuse: (next: string | null) => {
      refusal = next;
    },
    resolveWith: (next: readonly Receipt[]) => {
      receipts = next;
    },
    storeMail: (next: () => Promise<readonly RowMail[]>) => {
      stored = next;
    },
    onSend: (listener: (request: SendRequest) => void) => {
      sendListener = listener;
    },
    hold: (): (() => void) => {
      let release: () => void = () => undefined;
      held = new Promise((resolve) => {
        release = () => {
          held = null;
          resolve();
        };
      });
      return () => release();
    },
  };
}

// The mailbox for a harness's parts: every send taken.
export const FAKE_MAILBOX = fakeDependency(
  mailboxMainKey,
  () => fakeMailbox().exports as MailboxMainExports,
);

// Contributions for a harness's parts: read, with no strategy of any feature.
export const FAKE_CONTRIBUTIONS = fakeDependency(
  contributionsMainKey,
  (consumer) =>
    ({
      registerFeature: () => consumer.track({ dispose: () => undefined }),
      strategies: () => [],
      onChanged: () => consumer.track({ dispose: () => undefined }),
      ready: Promise.resolve(),
    }) satisfies ContributionsMainExports,
);

// Chat for a harness's parts: every instruction taken and disposable.
export const FAKE_CHAT = fakeDependency(chatMainKey, (consumer) => ({
  addInstructions: () => consumer.track({ dispose: () => undefined }),
  activeTime: () => null,
  workFolders: () => [],
}));

// Forms for a harness's parts: no session holds an open form.
export const FAKE_FORMS = fakeDependency(
  formsMainKey,
  () => ({ hasOpenForm: () => false }) as unknown as FormsMainExports,
);

// The real engine main part over the fakes, with the one profile `personal`
// registered under harness `claude`, and its exports as the dependency a
// workflow plugin's part under test takes.
export function startEngineMainPart(options: { drive?: boolean } = {}) {
  const state = createSlotStore(() => undefined);
  state
    .publish(coreAgentHarnessesSlot)
    .set(
      'claude',
      harnessInfo({ profiles: [{ name: 'personal', configDir: '~/.c' }] }),
    );
  const engine = startMainPart(workflowMainPart, {
    drive: options.drive,
    state,
    dependencies: [
      FAKE_SESSIONS,
      FAKE_CHAT,
      FAKE_CONTRIBUTIONS,
      FAKE_FORMS,
      FAKE_MAILBOX,
    ],
  });
  const dependency = fakeDependency(
    workflowMainKey,
    (consumer) => engine.started().exports?.(consumer) as WorkflowMainExports,
  );
  return { engine, dependency };
}

// A contributions fake a test drives: `set` replaces a feature's strategies
// and tells its `onChanged` listeners; `resolveReady` and `rejectReady` settle
// `ready`, which stays pending until one runs; `registered` holds each key
// `registerFeature` took.
export function fakeContributions() {
  const strategies = new Map<FeatureKey, readonly Strategy<unknown>[]>();
  const listeners = new Map<
    FeatureKey,
    Set<(strategies: readonly Strategy<unknown>[]) => void>
  >();
  const registered: FeatureKey[] = [];
  let settle: { resolve(): void; reject(error: Error): void } | null = null;
  const ready = new Promise<void>((resolve, reject) => {
    settle = { resolve, reject };
  });
  const exports: ContributionsMainExports = {
    registerFeature(key) {
      registered.push(key);
      return { dispose: () => undefined };
    },
    strategies: <V>(key: FeatureKey) =>
      (strategies.get(key) ?? []) as readonly Strategy<V>[],
    onChanged(key, listener) {
      const held = listeners.get(key) ?? new Set();
      listeners.set(key, held);
      held.add(listener);
      return { dispose: () => held.delete(listener) };
    },
    ready,
  };
  return {
    exports,
    registered,
    set(key: FeatureKey, value: readonly Strategy<unknown>[]) {
      strategies.set(key, value);
      for (const listener of listeners.get(key) ?? []) {
        listener(value);
      }
    },
    resolveReady: () => settle?.resolve(),
    rejectReady: (error: Error) => settle?.reject(error),
  };
}
