import { vi } from 'vitest';
import type { Timers } from '../contracts/ambient';
import type { Alerts } from '../contracts/alerts';
import type { AppInstance } from '../contracts/app-instance';
import type {
  CommandHop,
  CommandId,
  CommandOutcome,
} from '../contracts/commands';
import {
  coreModeSlot,
  coreRuntimeMainSlot,
  coreRuntimePageSlot,
  type RuntimeCatalog,
} from '../contracts/core-state';
import type { DemoMainStep, DemoStep } from '../contracts/demo';
import type { Disposable, Registrations } from '../contracts/disposable';
import { harnessRegistryOf } from './agent-harness-registry.test-support';
import type { EditorHost } from '../contracts/editor';
import type { Files } from '../contracts/files';
import type { FuzzyMatcher } from '../contracts/fuzzy';
import type { ListPickerService } from '../contracts/list-picker';
import type { Git } from '../contracts/git';
import type { ImageEncoder } from '../contracts/images';
import type { AnchorOptions, HintWhere, Keymap } from '../contracts/keymap';
import type {
  BlockContribution,
  FenceContribution,
  MarkdownRenderer,
} from '../contracts/markdown';
import { blockNameProblem } from '../contracts/markdown';
import type { Log } from '../contracts/log';
import type { MarkupEditor } from '../contracts/markup';
import type { FocusTarget, OuterPanes } from '../contracts/panes';
import type { PullRequests } from '../contracts/pull-requests';
import type {
  AreaName,
  ChannelShape,
  CommandInfo,
  DependencyKey,
  DriveHost,
  MainApi,
  MainPart,
  MainServices,
  MainStart,
  Mode,
  ModeContext,
  ModeHandle,
  PageApi,
  LayoutShow,
  PageLayoutShow,
  PageModes,
  PagePart,
  PageServices,
  PageStart,
  PartStop,
  PluginCommands,
  PluginManifest,
  PluginState,
  ProcessName,
  PushedScope,
  ShowLayoutOptions,
  ShownLayouts,
  UntypedEvents,
} from '../contracts/plugin';
import type { ScreenCapture } from '../contracts/screen-capture';
import type { VisualPictures } from '../contracts/visual-pictures';
import type { SessionHost } from '../contracts/session-host';
import type { ConfigProblem } from '../contracts/settings';
import type { SlotKey, SlotWriter } from '../contracts/state';
import type { SystemStats } from '../contracts/system-stats';
import type { TerminalEmulator } from '../contracts/terminal-emulator';
import type { TerminalHost } from '../contracts/terminals';
import type { UiState } from '../contracts/ui-state';
import type { UserConfig } from '../contracts/user-config';
import type { VisualFrames } from '../contracts/visual-frames';
import { CommandRegistry } from './command-registry';
import { dataUrl } from './data-url';
import { createDemoStepRegistry, pluginDemoSteps } from './demo-step-registry';
import { createEventBus, type EventBus, pluginEvents } from './event-bus';
import { gateExternalLinks } from './external-links';
import { createFakeLoginStart } from './fake-login-start';
import { FakeProcesses } from './fake-processes';
import { fakeDriveHost } from './fake-drive-host';
import { uiStateOver } from './fake-ui-state.test-support';
import { createListeners, type Listeners } from './listeners';
import { coreCommands } from '../config/keymap';
import { createMemoryFiles, type MemoryFiles } from './memory-files';
import { posixPaths } from './paths/posix-paths';
import { fakePlatform } from './platform.test-support';
import { commandTarget } from './command-args';
import { normalVimKeys } from './key-hints';
import { keysFor } from './keys-for';
import { type PartContext, type PluginHost, startPlugins } from './plugin-host';
import { pluginLog } from './plugin-log';
import { createLatestHold } from './latest-hold';
import {
  commandInfos,
  qualify,
  requireDeclaredScope,
} from './plugin-manifests';
import {
  abortableProcesses,
  trackedAgentHarnesses,
  trackedAlerts,
  trackedEditor,
  trackedFiles,
  trackedMarkdown,
  trackedTerminals,
  trackedUserConfig,
} from './plugin-service-views';
import {
  createRuntimeCommands,
  type RuntimeCommands,
} from './runtime-commands';
import { scopedFiles } from './scoped-files';
import {
  createSlotStore,
  layoutState,
  mainPluginState,
  pluginState,
  type SlotStore,
} from './state/slot-store';
import { trackedTimers } from './tracked-timers';

// A provider the part under test depends on, faked: `exports` gets a consumer
// that counts each handle it tracks.
export interface FakeDependency<P extends ProcessName> {
  readonly key: DependencyKey<unknown, P>;
  exports(consumer: Registrations): unknown;
}

// `exports` returns the members the test needs, each typed as the provider's
// own; a member the provider lacks fails the typecheck.
export function fakeDependency<E, P extends ProcessName, K extends keyof E>(
  key: DependencyKey<E, P>,
  exports: (consumer: Registrations) => Pick<E, K>,
): FakeDependency<P> {
  return { key, exports };
}

// What the part under test holds live. `listeners`, `observers` and `frames`
// are page globals, so a real provider part's count there too. After `stop()`,
// `registrations` and `timers` cannot fail, as the host disposes the store that
// holds them: they are only meaningful mid-life.
export interface PartCounts {
  registrations: number;
  timers: number;
  listeners: number;
  observers: number;
  frames: number;
}

export const noCounts: Readonly<PartCounts> = {
  registrations: 0,
  timers: 0,
  listeners: 0,
  observers: 0,
  frames: 0,
};

// `hop` holds the run's sessions and whether it reports.
export interface HarnessCommandRun {
  id: CommandId;
  arg: unknown;
  hop: CommandHop;
}

// `started` throws while the part is stopped. `ready` calls every started
// part's `ready`, the real parts' and the part under test's, in start order, as
// a page load does once its parts start, then throws `part harness: ready of
// <id> failed: <error>` for the first part whose `ready` threw. `restart` stops
// a started part and starts it again on a new host with the same fakes and the
// same counts, so what a leaky `dispose` left stays counted, then calls every
// started part's `ready` as `ready` does, throwing the same way. `logs` holds
// the host's own lines too (`stopping <id>` under `plugin-host`). `advance` runs the due timers in due
// order, the clock reading each one's due time, and ends `ms` later. `emitted`
// holds what any started part emitted, in order, under its qualified name; it
// outlives the stop, so a test reads there what a late read emitted. `state` is
// the store every part of the harness shares, across stops and restarts. A
// test writes a slot through `state.publish(key).set(value)`: that claim is
// held until the writer's `dispose` and `counts` does not hold it, so a test
// publishes each key once and disposes the writer of a key the part under test
// publishes before that part starts. `commandRuns` holds each run sent to the
// other process, in order, under its qualified id with its hop; each resolves
// `ran`, unless a main harness's `remoteOutcome` answers it.
export interface PartHarness<Started> {
  started(): Started;
  ready(): void;
  counts(): PartCounts;
  advance(ms: number): void;
  emit(qualifiedEvent: string, data: unknown): void;
  readonly logs: readonly { source: string; message: string }[];
  readonly emitted: readonly HarnessEvent[];
  readonly state: SlotStore;
  readonly commandRuns: readonly HarnessCommandRun[];
  // Stops every part as `stop` says, an `end` when left out.
  stop(stop?: PartStop): Promise<void>;
  restart(): Promise<void>;
}

// `invoke` calls the live handler of the part under test and throws when none
// is live; `sent` holds what that part sent. `pushSettings` replaces what
// `settings()` reads for the part under test and tells its `onSettingsChanged`
// listeners. `configProblems` holds each part's last `services.configProblems`
// list by plugin id, the entry dropped when that part stops, as the app does.
export interface MainPartHarness<M extends PluginManifest> extends PartHarness<
  MainStart<M>
> {
  readonly files: MemoryFiles;
  readonly configProblems: ReadonlyMap<string, readonly ConfigProblem[]>;
  readonly processes: FakeProcesses;
  readonly drive: ReturnType<typeof fakeDriveHost> | null;
  invoke(method: string, ...args: unknown[]): unknown;
  pushSettings(settings: M['settings']): void;
  readonly sent: readonly { message: string; data: unknown }[];
}

export interface HarnessAnchor {
  element: HTMLElement;
  command: CommandId;
  options: AnchorOptions;
}

// `send` tells the channel listeners of the part under test. `fireWindow` calls
// each live `window` listener of `type` in added order, with `{ type }` when
// `event` is left out. `fences` and `blocks` hold the fences and markdown blocks
// live through the default `services.markdown`. `anchors` holds each anchor named through the fake
// `keys.anchor`, disposed ones included; `setWhere` moves the fake box focus and
// tells `keys.onWhereChanged`; `hintsShown` reads what `keys.setHintsShown` left.
// `pressCapture` hands `keys`, in vim notation, to the capture `keys.captureKey`
// armed, and `cancelCapture` cancels it, as an Esc would; each disarms it before
// the callback runs, as the page key engine does, and throws when none is armed.
// `pressCapture` throws on Esc, in any spelling: the engine never captures it.
// `isCapturing` reads whether one is armed.
// `picked` holds the qualified id of each mode whose handle's `picked` ran, in
// order. `restores` holds each restore handed to `restores.track`; the harness
// runs no page load, so `restores.onSettled` calls its listener at once, unless
// the options hold the restores: then each start of the part under test
// (`startPagePart` and `restart`) opens a restore window, held until
// `settleRestores`. `changeBase` moves the base scope and tells each pushed
// scope's `onBaseChanged`, as a scope change another view made would; a part's
// own `keys.setScope` tells none.
// `pushSettings` replaces what `settings()` reads for the part under test and tells
// its `onSettingsChanged` listeners. The fake `modes` writes `coreModeSlot` on each
// change of the shown mode, unless a test holds that slot's claim.
export interface PagePartHarness<M extends PluginManifest> extends PartHarness<
  PageStart<M>
> {
  send(message: string, data: unknown): void;
  fireWindow(type: string, event?: unknown): void;
  showLayouts(shown: ShownLayouts<unknown>): void;
  pushKeymap(keymap: Keymap): void;
  pushSettings(settings: M['settings']): void;
  readonly fences: readonly FenceContribution[];
  readonly blocks: readonly BlockContribution[];
  readonly anchors: readonly HarnessAnchor[];
  readonly picked: readonly string[];
  readonly restores: readonly Promise<unknown>[];
  settleRestores(): void;
  changeBase(scope: string): void;
  setWhere(where: HintWhere): void;
  hintsShown(): boolean;
  pressCapture(keys: string): void;
  cancelCapture(): void;
  isCapturing(): boolean;
  // The live mode added under qualified id `id`; throws when none is live.
  mode(id: string): Mode;
  // The title bar context the live mode `id`'s handle set last; null before any.
  modeContext(id: string): ModeContext | null;
  // The activity bar count the live mode `id`'s handle set last; null before any.
  modeCount(id: string): number | null;
  // Sets what every mode handle's `sideBarShown` reads; false until set.
  setSideBarShown(isShown: boolean): void;
  // The base scope `keys.setScope` set last, qualified; `idle` at the start.
  scope(): string;
  // The outer panes `panes.setOuterPanes` set last, null for none.
  outerPanes(): OuterPanes | null;
  // The focus target `panes.setFocusTarget` set last, null for none.
  focusTarget(): FocusTarget | null;
}

// `services` replaces the named default services, and a replaced service counts
// nothing. A replaced `files`, `processes`, `alerts`, `agentHarnesses`, `demoSteps` or `userConfig` still runs
// through its per-plugin view, as `createMainApi` does; left out, `demoSteps` is a
// fresh registry. `parts` holds real
// providers, started before the part in listed order and stopped after it.
// `state` replaces the harness's own slot store, to seed a slot before the start.
// `remoteOutcome` answers each run sent to the page, once it joins
// `commandRuns`: a `skipped`, or a rejection as when no page started; left out,
// each resolves `ran`.
export interface MainPartHarnessOptions<M extends PluginManifest> {
  dependencies?: readonly FakeDependency<'main'>[];
  settings?: M['settings'];
  services?: Partial<Omit<MainServices, 'timers' | 'log'>>;
  drive?: boolean;
  parts?: readonly MainPart[];
  state?: SlotStore;
  remoteOutcome?(id: CommandId): Promise<CommandOutcome>;
}

// `invoke` answers the `channel.invoke` of the part under test, which otherwise
// never settles. A replaced `editor`, `markdown`, `terminals` or `demoSteps`
// still runs through its per-plugin view, as `createPageApi` does; left out, `demoSteps` is
// a fresh registry. `firstModeTaken` holds the first mode
// the app's own first part would add, so no mode the part adds shows as it is
// added. `holdsRestores` holds the restore window each start of the part under
// test opens until the harness's `settleRestores`. `parts` and `state` are as on main.
// `layoutShow` makes each part's `layouts.show`, handed that part's fake page
// API, its manifest, the show's options and the inner show; left out, a show's
// `draw` throws `layouts.show draw not faked`.
export interface PagePartHarnessOptions<M extends PluginManifest> {
  // Runs at each fake anchor's `dispose`, to make one throw.
  anchorDispose?(): void;
  layoutShow?: HarnessLayoutShow;
  dependencies?: readonly FakeDependency<'page'>[];
  settings?: M['settings'];
  services?: Partial<Omit<PageServices, 'timers' | 'log'>>;
  invoke?(method: string, ...args: unknown[]): Promise<unknown>;
  firstModeTaken?: boolean;
  holdsRestores?: boolean;
  parts?: readonly PagePart[];
  state?: SlotStore;
}

// What makes a part's `layouts.show`. `show` is the inner show: it hands each
// set `showLayouts` gives to the options' `setLayouts` until its `dispose`.
export type HarnessLayoutShow = <L>(
  api: PageApi<PluginManifest, any, any, any>,
  manifest: PluginManifest,
  options: ShowLayoutOptions<L>,
  show: (options: ShowLayoutOptions<L>) => LayoutShow,
) => PageLayoutShow<L>;

export interface HarnessEvent {
  event: string;
  data: unknown;
}

interface HarnessLogLine {
  source: string;
  message: string;
}

// What every part of one harness shares, across restarts.
interface HarnessWorld {
  scheduler: Scheduler;
  bus: EventBus;
  // Appends to `logs`; the host and the core services log through it.
  log: Log;
  logs: HarnessLogLine[];
  emitted: HarnessEvent[];
  state: SlotStore;
  commandRuns: HarnessCommandRun[];
  commands: RuntimeCommands<any>;
  // The core commands and every command the harness's manifests declare, as
  // the served config holds.
  declared: Readonly<Record<CommandId, CommandInfo>>;
}

interface Scheduler {
  now(): number;
  set(run: () => void, ms: number): number;
  // False for a handle already run or cleared.
  clear(handle: number): boolean;
  advance(ms: number): void;
}

// What a host holds for each part it starts.
interface HostedStart {
  commands: object;
  exports?(consumer: Registrations): unknown;
  ready?(): void;
  dispose?(stop: PartStop): void | Promise<void>;
}

interface HostedPart {
  manifest: PluginManifest;
  begin(context: PartContext): HostedStart;
}

interface PartLifecycle<Started> {
  start(): void;
  started(): Started;
  ready(): void;
  stop(stop?: PartStop): Promise<void>;
  restart(): Promise<void>;
}

// The members both fake APIs build the same way, for one part.
interface CommonApi {
  register<T extends Disposable>(handle: T): T;
  liveHandle(): Disposable;
  events: MainApi<
    PluginManifest,
    ChannelShape,
    UntypedEvents,
    UntypedEvents
  >['events'];
  settings(): object;
  onSettingsChanged(): Disposable;
  dependency(key: DependencyKey<unknown>): unknown;
  log: MainServices['log'];
  timers: Timers;
  clock: { now(): number };
  state: PluginState<PluginManifest, ProcessName>;
}

function zeroCounts(): PartCounts {
  return { ...noCounts };
}

// Counts `handle` until its first `dispose`, from whichever caller.
function countedHandle<T extends Disposable>(handle: T, counts: PartCounts): T {
  const ownDispose = handle.dispose;
  let isLive = true;
  counts.registrations += 1;
  handle.dispose = () => {
    if (isLive) {
      isLive = false;
      counts.registrations -= 1;
      ownDispose.call(handle);
    }
  };
  return handle;
}

function countingConsumer(
  consumer: Registrations,
  counts: PartCounts,
): Registrations {
  return { track: (handle) => consumer.track(countedHandle(handle, counts)) };
}

function createScheduler(): Scheduler {
  const pending = new Map<number, { dueAt: number; run: () => void }>();
  let now = 0;
  let lastHandle = 0;
  const nextDueBy = (end: number) => {
    let next: { handle: number; dueAt: number; run: () => void } | undefined;
    for (const [handle, timer] of pending) {
      const isDue = timer.dueAt <= end;
      if (isDue && (next === undefined || timer.dueAt < next.dueAt)) {
        next = { handle, ...timer };
      }
    }
    return next;
  };
  return {
    now: () => now,
    set(run, ms) {
      lastHandle += 1;
      pending.set(lastHandle, { dueAt: now + ms, run });
      return lastHandle;
    },
    clear: (handle) => pending.delete(handle),
    advance(ms) {
      const end = now + ms;
      let next = nextDueBy(end);
      while (next !== undefined) {
        now = next.dueAt;
        pending.delete(next.handle);
        next.run();
        next = nextDueBy(end);
      }
      now = end;
    },
  };
}

function countingTimers(scheduler: Scheduler, counts: PartCounts): Timers {
  return {
    set(run, ms) {
      counts.timers += 1;
      return scheduler.set(() => {
        counts.timers -= 1;
        run();
      }, ms);
    },
    clear(handle) {
      if (scheduler.clear(handle)) {
        counts.timers -= 1;
      }
    },
  };
}

// Takes the catalog slot's claim at its first write, so a test that publishes a slot
// or shares a store with another harness meets no clash until a part writes.
function lazyCatalogWriter(
  store: SlotStore,
  key: SlotKey<RuntimeCatalog>,
): SlotWriter<RuntimeCatalog> {
  let writer: SlotWriter<RuntimeCatalog> | null = null;
  const reader = store.read(key, 'core');
  return {
    get: () => reader.get(),
    set(value) {
      writer ??= store.publish(key);
      writer.set(value);
    },
    dispose() {
      writer?.dispose();
    },
  };
}

// What every part of the harness runs commands on: a real registry and router over
// the commands `manifests` declare and the catalog slots. A run sent to the other
// process joins `commandRuns` with its hop, and resolves what `remoteOutcome`
// answers, `ran` without one.
function createWorld(
  state: SlotStore | undefined,
  process: ProcessName,
  manifests: readonly PluginManifest[],
  remoteOutcome?: (id: CommandId) => Promise<CommandOutcome>,
): HarnessWorld {
  const logs: HarnessLogLine[] = [];
  const log: Log = (source, message) => {
    logs.push({ source, message });
  };
  const store = state ?? createSlotStore(log);
  const commandRuns: HarnessCommandRun[] = [];
  const registry = new CommandRegistry<any>(log);
  const declared = commandInfos(coreCommands, manifests);
  const [ownKey, otherKey] =
    process === 'main'
      ? [coreRuntimeMainSlot, coreRuntimePageSlot]
      : [coreRuntimePageSlot, coreRuntimeMainSlot];
  return {
    scheduler: createScheduler(),
    bus: createEventBus(),
    log,
    logs,
    emitted: [],
    state: store,
    commandRuns,
    declared,
    commands: createRuntimeCommands<any>({
      process,
      registry,
      writer: lazyCatalogWriter(store, ownKey),
      other: store.read(otherKey, 'core'),
      served: () => declared,
      leader: () => ' ',
      async remote(id, arg, hop) {
        commandRuns.push({ id, arg, hop });
        return remoteOutcome === undefined ? 'ran' : remoteOutcome(id);
      },
    }),
  };
}

function commonApi(
  manifest: PluginManifest,
  context: PartContext,
  world: HarnessWorld,
  counts: PartCounts,
  settings: object,
  process: ProcessName,
): CommonApi {
  const register = <T extends Disposable>(handle: T): T =>
    context.registrations.track(countedHandle(handle, counts));
  const liveHandle = () => register<Disposable>({ dispose() {} });
  const coreLog = (source: string, message: string) => {
    world.logs.push({ source, message });
  };
  const recordingBus: EventBus = {
    on: world.bus.on,
    emit(qualifiedEvent, data) {
      world.emitted.push({ event: qualifiedEvent, data });
      world.bus.emit(qualifiedEvent, data);
    },
  };
  const events = pluginEvents<UntypedEvents, UntypedEvents>(
    recordingBus,
    manifest.id,
    coreLog,
  );
  return {
    register,
    liveHandle,
    events: {
      emit: events.emit,
      on: (qualifiedEvent, listener) =>
        register(events.on(qualifiedEvent, listener)),
    },
    settings: () => settings,
    onSettingsChanged: liveHandle,
    dependency: (key) => context.dependency(key.id),
    log: pluginLog(coreLog, manifest.id),
    timers: trackedTimers(
      countingTimers(world.scheduler, counts),
      context.registrations,
    ),
    clock: { now: world.scheduler.now },
    state: pluginState(world.state, manifest.id, process, register),
  };
}

// `picker` checking each scope against `manifest` as the page service does: at
// the `create` for a string or a function's first value, at the push for a
// function's later value.
function scopeCheckedPicker(
  manifest: PluginManifest,
  picker: ListPickerService,
): ListPickerService {
  return {
    ...picker,
    create(options = {}) {
      const { scope = 'picker' } = options;
      const scopeName = typeof scope === 'string' ? () => scope : scope;
      requireDeclaredScope(manifest, scopeName());
      return picker.create({
        ...options,
        scope: () => {
          const name = scopeName();
          requireDeclaredScope(manifest, name);
          return name;
        },
      });
    },
  };
}

// A service function that throws when called.
function notFakedCall(name: string): () => never {
  return () => {
    throw new Error(
      `part harness: services.${name} is not faked; pass it in options`,
    );
  };
}

// `name`'s service with every member not in `faked` throwing when called, so a
// part reads it freely and fails only on what it uses.
function notFaked<T extends object>(name: string, faked: Partial<T> = {}): T {
  return new Proxy(faked, {
    get: (target, member) =>
      member in target
        ? Reflect.get(target, member)
        : () => {
            throw new Error(
              `part harness: services.${name}.${String(member)} is not faked; pass it in options.services`,
            );
          },
  }) as T;
}

function neverSettles<T>(): Promise<T> {
  return new Promise(() => {});
}

function requireFakesListed(
  part: PluginManifest,
  process: ProcessName,
  dependencies: readonly FakeDependency<ProcessName>[],
) {
  for (const { key } of dependencies) {
    if (!part.dependsOn[process].includes(key.id)) {
      throw new Error(
        `part harness: fake dependency "${key.id}" is not in ${part.id}'s dependsOn.${process}`,
      );
    }
  }
}

function requireNoFakeIsReal(
  dependencies: readonly FakeDependency<ProcessName>[],
  realParts: readonly { manifest: PluginManifest }[],
) {
  for (const { key } of dependencies) {
    if (realParts.some(({ manifest }) => manifest.id === key.id)) {
      throw new Error(
        `part harness: "${key.id}" is both a fake dependency and a real part`,
      );
    }
  }
}

// The manifest of a plugin `id` that declares nothing, as a provider part or a
// stub stands under.
export function providerManifest(id: string): PluginManifest {
  return {
    id,
    label: id,
    description: 'A test plugin.',
    dependsOn: { main: [], page: [] },
    reads: { main: [], page: [] },
    commands: {},
    scopes: {},
    settings: {},
    settingInfo: {},
    themeTokens: {},
  };
}

// A page part of plugin `probe` that records each command run its process
// hears, with its arg, in `runs`, and hands `held` its `commands`, as another
// plugin holds them.
export function probePart(
  runs: [string, unknown][],
  held: { commands: PluginCommands | null } = { commands: null },
): PagePart {
  return {
    manifest: providerManifest('probe'),
    start(api) {
      held.commands = api.commands;
      api.commands.onDidRun((id, arg) => runs.push([id, arg]));
      return { commands: {} };
    },
  };
}

// The ids in the `dependsOn[process]` of `manifests` that nothing provides.
function idsToStub(
  manifests: readonly PluginManifest[],
  process: ProcessName,
  provided: ReadonlySet<string>,
): string[] {
  const listed = manifests.flatMap((manifest) => manifest.dependsOn[process]);
  return [...new Set(listed)].filter((id) => !provided.has(id));
}

// Starts `underTest` through the real host with one provider part per fake
// dependency, one stub per other listed id, and the real parts, the host
// logging through `log` into `logs`. `consumerView` counts only what the part
// under test files, since the host hands a provider each dependent's own
// store. `ready` throws on the first hosted part whose `ready` threw.
function partLifecycle<Started>(
  process: ProcessName,
  underTest: HostedPart,
  dependencies: readonly FakeDependency<ProcessName>[],
  realParts: readonly HostedPart[],
  counts: PartCounts,
  commands: CommandRegistry<any>,
  log: Log,
  logs: readonly HarnessLogLine[],
): PartLifecycle<Started> {
  let underTestStore: Registrations | null = null;
  const consumerView = (consumer: Registrations) =>
    consumer === underTestStore ? countingConsumer(consumer, counts) : consumer;
  const fakes: HostedPart[] = dependencies.map((dependency) => ({
    manifest: providerManifest(dependency.key.id),
    begin: () => ({
      commands: {},
      exports: (consumer) => dependency.exports(consumerView(consumer)),
    }),
  }));
  const reals: HostedPart[] = realParts.map(({ manifest, begin }) => ({
    manifest,
    begin(context) {
      const started = begin(context);
      return {
        commands: started.commands,
        exports: (consumer) => started.exports?.(consumerView(consumer)),
        ready: () => started.ready?.(),
        dispose: (stop) => started.dispose?.(stop),
      };
    },
  }));
  const stubs = idsToStub(
    [underTest.manifest, ...realParts.map(({ manifest }) => manifest)],
    process,
    new Set([...fakes, ...reals].map(({ manifest }) => manifest.id)),
  ).map((id): HostedPart => ({
    manifest: providerManifest(id),
    begin: () => ({ commands: {} }),
  }));
  const hosted = [...fakes, ...stubs, ...reals, underTest];
  const hostedIds = new Set(hosted.map(({ manifest }) => manifest.id));
  let host: PluginHost<HostedStart> | null = null;

  const runningHost = () => {
    if (host === null) {
      throw new Error(`part harness: ${underTest.manifest.id} is stopped`);
    }
    return host;
  };
  const lifecycle: PartLifecycle<Started> = {
    start() {
      host = startPlugins(
        hosted,
        process,
        (part, context) => {
          const isUnderTest = part === underTest;
          if (isUnderTest) {
            underTestStore = context.registrations;
          }
          const started = part.begin(context);
          for (const [short, handler] of Object.entries(started.commands)) {
            const handle = commands.register(
              qualify(part.manifest.id, short),
              handler,
              part.manifest.id,
            );
            context.registrations.track(
              isUnderTest ? countedHandle(handle, counts) : handle,
            );
          }
          return started;
        },
        undefined,
        [],
        log,
      );
    },
    started() {
      return runningHost().started.get(underTest.manifest.id) as Started;
    },
    ready() {
      const linesBefore = logs.length;
      runningHost().ready();
      requireNoReadyFailed(logs.slice(linesBefore), hostedIds);
    },
    async stop(stop: PartStop = 'end') {
      const stopping = host;
      host = null;
      await stopping?.stopAll(stop);
    },
    async restart() {
      await lifecycle.stop();
      lifecycle.start();
      lifecycle.ready();
    },
  };
  return lifecycle;
}

const readyFailedPrefix = 'ready failed: ';

// Throws on the first of `lines` the host logged for a hosted part whose
// `ready` threw.
function requireNoReadyFailed(
  lines: readonly HarnessLogLine[],
  hostedIds: ReadonlySet<string>,
) {
  const failed = lines.find(
    ({ source, message }) =>
      hostedIds.has(source) && message.startsWith(readyFailedPrefix),
  );
  if (failed !== undefined) {
    throw new Error(
      `part harness: ready of ${failed.source} failed: ${failed.message.slice(readyFailedPrefix.length)}`,
    );
  }
}

function baseHarness<Started>(
  lifecycle: PartLifecycle<Started>,
  world: HarnessWorld,
  counts: PartCounts,
): PartHarness<Started> {
  return {
    started: lifecycle.started,
    ready: lifecycle.ready,
    counts: () => ({ ...counts }),
    advance: world.scheduler.advance,
    emit: world.bus.emit,
    logs: world.logs,
    emitted: world.emitted,
    state: world.state,
    commandRuns: world.commandRuns,
    stop: lifecycle.stop,
    restart: lifecycle.restart,
  };
}

// What main's fake API writes to for one part. A real part gets its own, which
// nothing reads, so its handles count nowhere and its channel stays its own.
interface MainRecord {
  counts: PartCounts;
  handlers: Map<string, (...args: never[]) => unknown>;
  sent: { message: string; data: unknown }[];
  layoutsRegistered: boolean;
  settings: object;
  settingsListeners: Listeners<object>;
}

function newMainRecord(
  settings: object,
  counts: PartCounts = zeroCounts(),
): MainRecord {
  return {
    counts,
    handlers: new Map(),
    sent: [],
    layoutsRegistered: false,
    settings,
    settingsListeners: createListeners(),
  };
}

// What every main part of one harness shares.
interface MainWorld extends HarnessWorld {
  files: MemoryFiles;
  processes: FakeProcesses;
  drive: ReturnType<typeof fakeDriveHost> | null;
  configProblems: Map<string, readonly ConfigProblem[]>;
  replaced: Partial<Omit<MainServices, 'timers' | 'log'>>;
  randomHex(): string;
  randomUuid(): string;
}

const DEV_APP: AppInstance = {
  id: 'wigley-ai-gui-dev',
  displayName: 'Auri Dev',
  isDev: true,
};

// Each member calls `files`' own at call time, so a spy a test sets after the
// part starts sees the part's calls.
function countingWatches(files: Files, counts: PartCounts): Files {
  return {
    read: (...args) => files.read(...args),
    modified: (...args) => files.modified(...args),
    readStart: (...args) => files.readStart(...args),
    readEnd: (...args) => files.readEnd(...args),
    write: (...args) => files.write(...args),
    writePrivate: (...args) => files.writePrivate(...args),
    writeBytes: (...args) => files.writeBytes(...args),
    append: (...args) => files.append(...args),
    readBytes: (...args) => files.readBytes(...args),
    list: (...args) => files.list(...args),
    stat: (...args) => files.stat(...args),
    realPath: (...args) => files.realPath(...args),
    makeFolder: (...args) => files.makeFolder(...args),
    rename: (...args) => files.rename(...args),
    copy: (...args) => files.copy(...args),
    trash: (...args) => files.trash(...args),
    deleteFile: (...args) => files.deleteFile(...args),
    removeFolder: (...args) => files.removeFolder(...args),
    watch: (...args) => countedHandle(files.watch(...args), counts),
  };
}

function createMainWorld(
  drive: boolean,
  replaced: MainWorld['replaced'],
  state: SlotStore | undefined,
  manifests: readonly PluginManifest[],
  remoteOutcome: ((id: CommandId) => Promise<CommandOutcome>) | undefined,
): MainWorld {
  const world = createWorld(state, 'main', manifests, remoteOutcome);
  let hexes = 0;
  let uuids = 0;
  return {
    ...world,
    files: createMemoryFiles({ now: world.scheduler.now }),
    processes: new FakeProcesses(),
    drive: drive ? fakeDriveHost() : null,
    configProblems: new Map(),
    replaced,
    randomHex() {
      hexes += 1;
      return String(hexes).padStart(8, '0');
    },
    randomUuid() {
      uuids += 1;
      return `00000000-0000-4000-8000-${String(uuids).padStart(12, '0')}`;
    },
  };
}

function countedDrive(
  host: DriveHost | undefined,
  register: CommonApi['register'],
): DriveHost | null {
  if (host === undefined) {
    return null;
  }
  return { add: (name, action) => register(host.add(name, action)) };
}

function fakeLayoutsRegister(
  manifest: PluginManifest,
  record: MainRecord,
  register: CommonApi['register'],
): Disposable {
  if (record.layoutsRegistered) {
    throw new Error(`layouts of ${manifest.id} already registered`);
  }
  record.layoutsRegistered = true;
  return register({
    dispose() {
      record.layoutsRegistered = false;
    },
  });
}

// One part's `services.configProblems`: `set` replaces the part's entry in
// `world.configProblems`, and the part's registrations disposing, after the
// first `set`, delete it.
function harnessConfigProblems(
  world: MainWorld,
  manifest: PluginManifest,
  context: PartContext,
): MainServices['configProblems'] {
  let isTracked = false;
  return {
    set(problems) {
      world.configProblems.set(manifest.id, [...problems]);
      if (!isTracked) {
        isTracked = true;
        context.registrations.track({
          dispose() {
            isTracked = false;
            world.configProblems.delete(manifest.id);
          },
        });
      }
    },
  };
}

function fakeMainApi(
  manifest: PluginManifest,
  context: PartContext,
  world: MainWorld,
  record: MainRecord,
): MainApi<PluginManifest, any, any, any> {
  const common = commonApi(
    manifest,
    context,
    world,
    record.counts,
    record.settings,
    'main',
  );
  const { register } = common;
  const { handlers, sent, counts } = record;
  const { replaced } = world;
  const defaultFiles = countingWatches(world.files, counts);
  const partFiles = trackedFiles(defaultFiles, context.registrations);
  const pluginCommands = world.commands.forPlugin(manifest.id, register);
  return {
    commands: pluginCommands.commands,
    keys: { bind: pluginCommands.bind },
    channel: {
      handle(method, handler) {
        if (handlers.has(method)) {
          throw new Error(
            `Plugin "${manifest.id}" registered a main handler for "${method}" twice`,
          );
        }
        handlers.set(method, handler);
        return register({
          dispose() {
            if (handlers.get(method) === handler) {
              handlers.delete(method);
            }
          },
        });
      },
      send(message, data) {
        sent.push({ message, data });
      },
    },
    events: common.events,
    settings: () => record.settings,
    onSettingsChanged: (listener) =>
      register(record.settingsListeners.add(listener)),
    dependency: common.dependency as MainApi<
      PluginManifest,
      any,
      any,
      any
    >['dependency'],
    data: scopedFiles(partFiles, `/data/${manifest.id}`, posixPaths),
    dataFolder: `/data/${manifest.id}`,
    drive: countedDrive(world.drive?.host, register),
    layouts: {
      register: () => fakeLayoutsRegister(manifest, record, register),
      names: () => ['default'],
    },
    state: mainPluginState(world.state, manifest, common.register),
    services: {
      clock: common.clock,
      randomHex: world.randomHex,
      randomUuid: world.randomUuid,
      homeDir: '/home',
      agentEnvironment: {},
      agentHomeDir: '/home',
      tempFolders: [],
      paths: posixPaths,
      platform: fakePlatform('macos'),
      runMode: 'selfTest',
      selfTest: null,
      appInstance: DEV_APP,
      appVersion: '0.0.0',
      appBuild: null,
      cloneDir: null,
      appDir: '/app',
      window: {
        show() {},
        summon: () => false,
        isFocused: () => false,
        chooseFolder: async () => null,
        capture: () =>
          Promise.reject(new Error('part harness: no window to capture')),
      },
      openExternal: gateExternalLinks(async () => undefined),
      downloadsDir: '/home/Downloads',
      revealPath() {},
      git: notFaked<Git>('git'),
      pullRequests: notFaked<PullRequests>('pullRequests'),
      sessionHost: notFaked<SessionHost>('sessionHost'),
      terminals: notFaked<TerminalHost>('terminals'),
      images: notFaked<ImageEncoder>('images'),
      systemStats: notFaked<SystemStats>('systemStats'),
      processInspector: null,
      screenCapture: notFaked<ScreenCapture>('screenCapture'),
      visualPictures: notFaked<VisualPictures>('visualPictures'),
      // Refuses no switch-off, and its holds start nothing.
      pluginSwitch: {
        mayDisable: async () => null,
        runDisabledForNow: async () => ({ dispose() {} }),
      },
      configProblems: harnessConfigProblems(world, manifest, context),
      loginStart: createFakeLoginStart(),
      ...replaced,
      files:
        replaced.files === undefined
          ? partFiles
          : trackedFiles(replaced.files, context.registrations),
      userConfig:
        replaced.userConfig === undefined
          ? notFaked<UserConfig>('userConfig')
          : trackedUserConfig(replaced.userConfig, context.registrations),
      processes: abortableProcesses(
        replaced.processes ?? world.processes,
        context.registrations,
      ),
      alerts: trackedAlerts(
        replaced.alerts ?? notFaked<Alerts>('alerts'),
        context.registrations,
      ),
      agentHarnesses: trackedAgentHarnesses(
        replaced.agentHarnesses ?? harnessRegistryOf([]),
        context.registrations,
      ),
      demoSteps: pluginDemoSteps(
        replaced.demoSteps ?? createDemoStepRegistry<DemoMainStep>(),
        manifest.id,
        context.registrations,
      ),
      log: common.log,
      timers: common.timers,
    },
  };
}

export function startMainPart<M extends PluginManifest>(
  part: MainPart<M>,
  options: MainPartHarnessOptions<M> = {},
): MainPartHarness<M> {
  const dependencies = options.dependencies ?? [];
  const realParts = options.parts ?? [];
  requireFakesListed(part.manifest, 'main', dependencies);
  requireNoFakeIsReal(dependencies, realParts);
  const world = createMainWorld(
    options.drive === true,
    options.services ?? {},
    options.state,
    [part.manifest, ...realParts.map(({ manifest }) => manifest)],
    options.remoteOutcome,
  );
  const record = newMainRecord(options.settings ?? part.manifest.settings);
  const beginOn = (
    each: { manifest: PluginManifest; start(api: never): HostedStart },
    partRecord: MainRecord,
  ): HostedPart => ({
    manifest: each.manifest,
    begin: (context) =>
      each.start(
        fakeMainApi(each.manifest, context, world, partRecord) as never,
      ),
  });
  const lifecycle = partLifecycle<MainStart<M>>(
    'main',
    beginOn(part, record),
    dependencies,
    realParts.map((real) =>
      beginOn(real, newMainRecord(real.manifest.settings)),
    ),
    record.counts,
    world.commands.registry,
    world.log,
    world.logs,
  );
  lifecycle.start();
  return {
    ...baseHarness(lifecycle, world, record.counts),
    files: world.files,
    configProblems: world.configProblems,
    processes: world.processes,
    drive: world.drive,
    sent: record.sent,
    pushSettings(settings) {
      record.settings = settings;
      record.settingsListeners.tell(settings);
    },
    invoke(method, ...args) {
      const handler = record.handlers.get(method) as
        | ((...handlerArgs: unknown[]) => unknown)
        | undefined;
      if (handler === undefined) {
        throw new Error(`part harness: no handler for ${method}`);
      }
      return handler(...args);
    },
  };
}

// What the page's fake API writes to for one part; see `MainRecord`. One
// `uiState` per record, as the page store keeps one per page, so a restarted
// part still hears a key listener its stopped run leaked.
interface PageRecord {
  counts: PartCounts;
  channelListeners: Map<string, Listeners<unknown>>;
  shows: Listeners<ShownLayouts<unknown>>;
  uiState: UiState;
  settings: object;
  settingsListeners: Listeners<object>;
  invoke?(method: string, ...args: unknown[]): Promise<unknown>;
}

function newPageRecord(
  settings: object,
  counts: PartCounts = zeroCounts(),
  invoke?: PageRecord['invoke'],
): PageRecord {
  return {
    counts,
    channelListeners: new Map(),
    shows: createListeners(),
    uiState: uiStateOver(new Map()),
    settings,
    settingsListeners: createListeners(),
    invoke,
  };
}

// A mode the fake registry holds: its qualified id, the calls it hears, the
// mode a part added, null for the harness's own first mode, and the context and
// count its handle set last.
interface FakeLiveMode {
  id: string;
  mode: Pick<Mode, 'shown' | 'hidden'>;
  added: Mode | null;
  context: ModeContext | null;
  count: number | null;
}

// What every page part of one harness shares: the page core's single slots.
interface PageWorld extends HarnessWorld {
  replaced: Partial<Omit<PageServices, 'timers' | 'log'>>;
  keymapListeners: Listeners<Keymap>;
  keymap: Keymap;
  scope: string;
  transparency: 'full' | 'reduced' | null;
  // The live modes in add order, and the shown one.
  liveModes: FakeLiveMode[];
  shownMode: FakeLiveMode | null;
  picked: string[];
  restores: Promise<unknown>[];
  // False from each page load's start until `settleRestores` while the
  // options hold the restores.
  areRestoresSettled: boolean;
  settledListeners: Listeners<null>;
  baseListeners: Listeners<string>;
  // What every mode handle's `sideBarShown` reads.
  isSideBarShown: boolean;
  // The outer panes `panes.setOuterPanes` set last.
  outerPanes: OuterPanes | null;
  // The focus target `panes.setFocusTarget` set last.
  focusTarget: FocusTarget | null;
  fences: FenceContribution[];
  blocks: BlockContribution[];
  anchors: HarnessAnchor[];
  where: HintWhere;
  whereListeners: Listeners<HintWhere>;
  hintsShown: boolean;
  hintsHold: { hold(shown: boolean): Disposable };
  anchorDispose?(): void;
  layoutShow?: HarnessLayoutShow;
  // The capture `keys.captureKey` armed, null when none is.
  capture: HarnessCapture | null;
}

interface HarnessCapture {
  onKey(keys: string): void;
  onCancel(): void;
}

// Disarms the armed capture and returns it, throwing when none is armed.
function takeCapture(world: PageWorld): HarnessCapture {
  const capture = world.capture;
  if (capture === null) {
    throw new Error('no key capture is armed');
  }
  world.capture = null;
  return capture;
}

function createPageWorld(
  replaced: PageWorld['replaced'],
  firstModeTaken: boolean,
  state: SlotStore | undefined,
  manifests: readonly PluginManifest[],
): PageWorld {
  const firstMode: FakeLiveMode | null = firstModeTaken
    ? {
        id: 'part-harness.first-mode',
        mode: { shown() {}, hidden() {} },
        added: null,
        context: null,
        count: null,
      }
    : null;
  const world: PageWorld = {
    ...createWorld(state, 'page', manifests),
    replaced,
    keymapListeners: createListeners(),
    keymap: {
      editor: { leader: ' ', remaps: [], binds: [] },
      page: [],
      app: [],
      intercept: [],
      global: [],
      groups: {},
    },
    scope: 'idle',
    transparency: null,
    liveModes: firstMode === null ? [] : [firstMode],
    shownMode: firstMode,
    picked: [],
    restores: [],
    areRestoresSettled: true,
    settledListeners: createListeners(),
    baseListeners: createListeners(),
    isSideBarShown: false,
    outerPanes: null,
    focusTarget: null,
    fences: [],
    blocks: [],
    anchors: [],
    where: 'page',
    whereListeners: createListeners(),
    hintsShown: true,
    hintsHold: createLatestHold<boolean>(true, (shown) => {
      world.hintsShown = shown;
    }),
    capture: null,
  };
  tellShownMode(world.state, firstMode?.id ?? '');
  return world;
}

function fakePushedScope(
  scope: string,
  common: Pick<CommonApi, 'register'>,
  baseListeners: Listeners<string>,
): PushedScope {
  let isPopped = false;
  const heard: Disposable[] = [];
  const pushed: PushedScope = {
    pop() {
      if (isPopped) {
        throw new Error(`Scope ${scope} was already popped`);
      }
      pushed.dispose();
    },
    onBaseChanged(listener) {
      const handle = baseListeners.add(listener);
      heard.push(handle);
      return common.register(handle);
    },
    dispose() {
      isPopped = true;
      for (const handle of heard.splice(0)) {
        handle.dispose();
      }
    },
  };
  return common.register(pushed);
}

// Writes `coreModeSlot` as the page core does on each change, unless a test holds
// the slot's claim to write it itself.
function tellShownMode(state: SlotStore, modeId: string): void {
  if (state.isHeld(coreModeSlot.id)) {
    return;
  }
  const writer = state.publish(coreModeSlot);
  writer.set(modeId);
  writer.dispose();
}

function revealFakeMode(world: PageWorld, entry: FakeLiveMode): void {
  world.shownMode = entry;
  entry.mode.shown();
  tellShownMode(world.state, entry.id);
}

// The registry of `createModes` without its DOM: the side bar stays hidden and no
// element's `hidden` changes.
function fakeModes(
  manifest: PluginManifest,
  world: PageWorld,
  common: CommonApi,
): PageModes {
  const { liveModes } = world;
  return {
    add(mode) {
      const id = qualify(manifest.id, mode.id);
      if (liveModes.some((live) => live.id === id)) {
        throw new Error(`Mode "${id}" is added twice`);
      }
      const entry: FakeLiveMode = {
        id,
        mode,
        added: mode,
        context: null,
        count: null,
      };
      liveModes.push(entry);
      const isDisposed = () => !liveModes.includes(entry);
      const handle: ModeHandle = common.register({
        show() {
          if (world.shownMode === entry || isDisposed()) {
            return;
          }
          world.shownMode?.mode.hidden();
          revealFakeMode(world, entry);
        },
        isShown: () => world.shownMode === entry,
        setContext(context) {
          entry.context = context;
        },
        setCount(count) {
          entry.count = count;
        },
        toggleSideBar() {
          if (mode.sideBar === undefined && !isDisposed()) {
            throw new Error(`Mode "${id}" has no side bar`);
          }
        },
        picked() {
          world.picked.push(id);
        },
        sideBarShown: () => world.isSideBarShown,
        dispose() {
          if (isDisposed()) {
            return;
          }
          liveModes.splice(liveModes.indexOf(entry), 1);
          if (world.shownMode !== entry) {
            return;
          }
          world.shownMode = null;
          const [first] = liveModes;
          if (first === undefined) {
            tellShownMode(world.state, '');
          } else {
            revealFakeMode(world, first);
          }
        },
      });
      if (world.shownMode === null) {
        revealFakeMode(world, entry);
      }
      return handle;
    },
    shown() {
      if (world.shownMode === null) {
        throw new Error('part harness: no mode is live');
      }
      return world.shownMode.id;
    },
    stepTab: (by) => world.shownMode?.added?.stepTab?.(by) ?? false,
  };
}

function fenceKey({ language }: FenceContribution): string {
  return language.trim().toLowerCase();
}

function fakeMarkdown(
  world: PageWorld,
  counts: PartCounts,
  registrations: Registrations,
): MarkdownRenderer {
  const registries = notFaked<MarkdownRenderer>('markdown', {
    addFence(fence) {
      const key = fenceKey(fence);
      if (world.fences.some((live) => fenceKey(live) === key)) {
        throw new Error(`fence ${key} is already registered`);
      }
      world.fences.push(fence);
      return countedHandle(
        {
          dispose() {
            world.fences.splice(world.fences.indexOf(fence), 1);
          },
        },
        counts,
      );
    },
    addBlock(block) {
      const problem = blockNameProblem(block.name);
      if (problem !== null) {
        throw new Error(problem);
      }
      if (world.blocks.some((live) => live.name === block.name)) {
        throw new Error(`block ${block.name} is already registered`);
      }
      world.blocks.push(block);
      return countedHandle(
        {
          dispose() {
            world.blocks.splice(world.blocks.indexOf(block), 1);
          },
        },
        counts,
      );
    },
  });
  return notFaked<MarkdownRenderer>(
    'markdown',
    trackedMarkdown(registries, registrations),
  );
}

// The inner show of `options`: hands each set `shows` tells to
// `options.setLayouts` until its `dispose`.
function innerLayoutShow<L>(
  shows: Listeners<ShownLayouts<unknown>>,
  options: ShowLayoutOptions<L>,
): LayoutShow {
  const listening = shows.add((shown) =>
    options.setLayouts(shown as ShownLayouts<L>),
  );
  return { refresh() {}, dispose: () => listening.dispose() };
}

// The inner show with a `draw` that throws `not faked`: the owner show that
// draws lives in `src/shared/page/layout-host`, a layer this module may not
// import.
const throwingLayoutShow: HarnessLayoutShow = (
  _api,
  _manifest,
  options,
  show,
) => ({
  ...show(options),
  draw() {
    throw new Error('layouts.show draw not faked');
  },
});

function fakePageChannelOn(
  record: PageRecord,
  message: string,
  listener: (data: never) => void,
  register: CommonApi['register'],
): Disposable {
  const listeners =
    record.channelListeners.get(message) ?? createListeners<unknown>();
  record.channelListeners.set(message, listeners);
  return register(listeners.add(listener as (data: unknown) => void));
}

function fakePageApi(
  manifest: PluginManifest,
  context: PartContext,
  world: PageWorld,
  record: PageRecord,
): PageApi<PluginManifest, any, any, any> {
  const common = commonApi(
    manifest,
    context,
    world,
    record.counts,
    record.settings,
    'page',
  );
  const { register, liveHandle } = common;
  const { replaced } = world;
  const pluginCommands = world.commands.forPlugin(manifest.id, register);
  const area = {
    contribute: liveHandle,
  };
  const areas: Record<
    Exclude<AreaName, 'activityBar' | 'sideBar' | 'main'>,
    typeof area
  > = {
    titleBar: area,
    panel: area,
    statusBar: area,
    leftBar: area,
    rightBar: area,
    overlay: area,
  };
  const api: PageApi<PluginManifest, any, any, any> = {
    areas,
    channel: {
      invoke: (method: string, ...args: unknown[]) =>
        record.invoke === undefined
          ? neverSettles()
          : record.invoke(method, ...args),
      on: (message: string, listener: (data: never) => void) =>
        fakePageChannelOn(record, message, listener, register),
    } as PageApi<PluginManifest, any, any, any>['channel'],
    events: common.events,
    keys: {
      setScope(scope) {
        world.scope = qualify(manifest.id, scope);
      },
      pushScope: (scope) =>
        fakePushedScope(
          qualify(manifest.id, scope),
          common,
          world.baseListeners,
        ),
      scope: () => world.scope,
      onPending: liveHandle,
      holdPending() {},
      cancelPending() {},
      captureKey(onKey, onCancel) {
        const capture: HarnessCapture = { onKey, onCancel };
        const previousCapture = world.capture;
        world.capture = capture;
        previousCapture?.onCancel();
        return register<Disposable>({
          dispose() {
            if (world.capture === capture) {
              world.capture = null;
            }
          },
        });
      },
      keymap: () => world.keymap,
      onKeymapChanged: (listener) =>
        register(world.keymapListeners.add(listener)),
      label: (id) => id,
      // Any core command or command the harness's manifests declare, as the
      // served config holds; a fake dependency's commands stay absent.
      command: (id) =>
        Object.hasOwn(world.declared, id) ? world.declared[id] : undefined,
      scopes: [],
      bind: pluginCommands.bind,
      keysFor: (command, scope, where, arg) =>
        keysFor(world.keymap, command, scope, 'macos', where, arg),
      anchor(element, command, options = {}) {
        world.anchors.push({ element, command, options });
        return register<Disposable>({
          dispose: world.anchorDispose ?? (() => undefined),
        });
      },
      where: () => world.where,
      onWhereChanged: (listener) =>
        register(world.whereListeners.add(listener)),
      setHintsShown: (shown) => register(world.hintsHold.hold(shown)),
      placedIn: (scope) =>
        new Set(
          world.anchors
            .filter(({ options }) => [scope, undefined].includes(options.scope))
            .map(({ command, options }) => commandTarget(command, options.arg)),
        ),
    },
    modes: fakeModes(manifest, world, common),
    shell: { setLayout: liveHandle },
    transparency: {
      override(transparency) {
        world.transparency = transparency;
      },
      overridden: () => world.transparency,
    },
    panes: {
      setResizeTarget() {},
      setFocusTarget(target) {
        world.focusTarget = target;
      },
      setOuterPanes(outer) {
        world.outerPanes = outer;
      },
    },
    drops: { addTarget: liveHandle, savePasted: () => neverSettles() },
    restores: {
      track(restore) {
        world.restores.push(restore);
      },
      onSettled(listener) {
        if (world.areRestoresSettled) {
          listener();
          return liveHandle();
        }
        return register(world.settledListeners.add(() => listener()));
      },
    },
    settings: () => record.settings,
    onSettingsChanged: (listener) =>
      register(record.settingsListeners.add(listener)),
    platform: fakePlatform('macos'),
    commands: pluginCommands.commands,
    dependency: common.dependency as PageApi<
      PluginManifest,
      any,
      any,
      any
    >['dependency'],
    dataUrl: (path, revision) => dataUrl(manifest.id, revision, path),
    layouts: {
      show: (options) =>
        register(
          (world.layoutShow ?? throwingLayoutShow)(
            api,
            manifest,
            options,
            (inner) => innerLayoutShow(record.shows, inner),
          ),
        ),
    },
    state: {
      ...common.state,
      forLayouts: layoutState(world.state, manifest.id, register),
    },
    services: {
      fuzzy: notFaked<FuzzyMatcher>('fuzzy'),
      chooseFolder: notFakedCall('chooseFolder'),
      openExternal: notFakedCall('openExternal'),
      markup: notFaked<MarkupEditor>('markup'),
      visualFrames: notFaked<VisualFrames>('visualFrames'),
      toast(text, tone) {
        world.logs.push({
          source: manifest.id,
          message: `toast ${tone}: ${text}`,
        });
      },
      clock: common.clock,
      paths: posixPaths,
      homeDir: '/home',
      runMode: 'selfTest',
      uiState: record.uiState,
      ...replaced,
      picker:
        replaced.picker === undefined
          ? notFaked<ListPickerService>('picker')
          : scopeCheckedPicker(manifest, replaced.picker),
      editor:
        replaced.editor === undefined
          ? notFaked<EditorHost>('editor')
          : trackedEditor(replaced.editor, context.registrations),
      markdown:
        replaced.markdown === undefined
          ? fakeMarkdown(world, record.counts, context.registrations)
          : trackedMarkdown(replaced.markdown, context.registrations),
      terminals: trackedTerminals(
        replaced.terminals ?? notFaked<TerminalEmulator>('terminals'),
        context.registrations,
      ),
      demoSteps: pluginDemoSteps(
        replaced.demoSteps ?? createDemoStepRegistry<DemoStep>(),
        manifest.id,
        context.registrations,
      ),
      log: common.log,
      timers: common.timers,
    },
  };
  return api;
}

interface LiveDomListener {
  type: string;
  listener: (event: unknown) => void;
  isCapture: boolean;
}

function isCaptureOption(options: unknown): boolean {
  return (
    options === true ||
    (options as { capture?: boolean } | undefined)?.capture === true
  );
}

// Listeners as a DOM target keeps them: one per type, listener and capture flag.
function countingEventTarget(counts: PartCounts) {
  const live: LiveDomListener[] = [];
  const indexOf = (type: string, listener: unknown, options: unknown) =>
    live.findIndex(
      (each) =>
        each.type === type &&
        each.listener === listener &&
        each.isCapture === isCaptureOption(options),
    );
  return {
    members: {
      addEventListener(
        type: string,
        listener: (event: unknown) => void,
        options?: unknown,
      ) {
        if (indexOf(type, listener, options) === -1) {
          live.push({ type, listener, isCapture: isCaptureOption(options) });
          counts.listeners += 1;
        }
      },
      removeEventListener(type: string, listener: unknown, options?: unknown) {
        const index = indexOf(type, listener, options);
        if (index !== -1) {
          live.splice(index, 1);
          counts.listeners -= 1;
        }
      },
    },
    fire(type: string, event: unknown) {
      for (const each of Array.from(live)) {
        if (each.type === type && live.includes(each)) {
          each.listener(event);
        }
      }
    },
  };
}

function countingObserverClass(counts: PartCounts) {
  return class {
    private readonly targets = new Set<unknown>();

    observe(target: unknown) {
      if (this.targets.size === 0) {
        counts.observers += 1;
      }
      this.targets.add(target);
    }

    unobserve(target: unknown) {
      if (this.targets.delete(target) && this.targets.size === 0) {
        counts.observers -= 1;
      }
    }

    disconnect() {
      if (this.targets.size > 0) {
        counts.observers -= 1;
      }
      this.targets.clear();
    }

    takeRecords() {
      return [];
    }
  };
}

function countingFrames(counts: PartCounts) {
  const pending = new Set<number>();
  let lastFrame = 0;
  return {
    requestAnimationFrame() {
      lastFrame += 1;
      pending.add(lastFrame);
      counts.frames += 1;
      return lastFrame;
    },
    cancelAnimationFrame(frame: number) {
      if (pending.delete(frame)) {
        counts.frames -= 1;
      }
    },
  };
}

// A copy of the global `name` as a test stubbed it, its prototype's members
// included, so `vi.unstubAllGlobals` restores the existing one untouched. A
// test reads `document` and `window` after `startPagePart`, never the objects
// `installFocusFakeDom` stubbed.
function copyOfGlobal(name: 'document' | 'window'): object {
  const existing = (globalThis as { document?: object; window?: object })[name];
  return existing === undefined
    ? {}
    : Object.create(
        Object.getPrototypeOf(existing),
        Object.getOwnPropertyDescriptors(existing),
      );
}

// Stubs the page globals with counting fakes; returns what fires `window`'s
// listeners.
function stubPageGlobals(counts: PartCounts) {
  const windowTarget = countingEventTarget(counts);
  const documentTarget = countingEventTarget(counts);
  const frames = countingFrames(counts);
  const Observer = countingObserverClass(counts);
  vi.stubGlobal(
    'window',
    Object.assign(copyOfGlobal('window'), windowTarget.members, frames),
  );
  vi.stubGlobal(
    'document',
    Object.assign(copyOfGlobal('document'), documentTarget.members),
  );
  vi.stubGlobal('ResizeObserver', Observer);
  vi.stubGlobal('MutationObserver', Observer);
  vi.stubGlobal('IntersectionObserver', Observer);
  vi.stubGlobal('requestAnimationFrame', frames.requestAnimationFrame);
  vi.stubGlobal('cancelAnimationFrame', frames.cancelAnimationFrame);
  return windowTarget.fire;
}

export function startPagePart<M extends PluginManifest>(
  part: PagePart<M>,
  options: PagePartHarnessOptions<M> = {},
): PagePartHarness<M> {
  const dependencies = options.dependencies ?? [];
  const realParts = options.parts ?? [];
  requireFakesListed(part.manifest, 'page', dependencies);
  requireNoFakeIsReal(dependencies, realParts);
  const world = createPageWorld(
    options.services ?? {},
    options.firstModeTaken === true,
    options.state,
    [part.manifest, ...realParts.map(({ manifest }) => manifest)],
  );
  world.anchorDispose = options.anchorDispose;
  world.layoutShow = options.layoutShow;
  const holdsRestores = options.holdsRestores === true;
  world.areRestoresSettled = !holdsRestores;
  const record = newPageRecord(
    options.settings ?? part.manifest.settings,
    zeroCounts(),
    options.invoke,
  );
  const fireWindowListeners = stubPageGlobals(record.counts);
  const beginOn = (
    each: { manifest: PluginManifest; start(api: never): HostedStart },
    partRecord: PageRecord,
  ): HostedPart => ({
    manifest: each.manifest,
    begin: (context) =>
      each.start(
        fakePageApi(each.manifest, context, world, partRecord) as never,
      ),
  });
  const lifecycle = partLifecycle<PageStart<M>>(
    'page',
    beginOn(part, record),
    dependencies,
    realParts.map((real) =>
      beginOn(real, newPageRecord(real.manifest.settings)),
    ),
    record.counts,
    world.commands.registry,
    world.log,
    world.logs,
  );
  lifecycle.start();
  return {
    ...baseHarness(lifecycle, world, record.counts),
    // The restart's restore window is held again.
    restart() {
      world.areRestoresSettled = !holdsRestores;
      return lifecycle.restart();
    },
    fences: world.fences,
    blocks: world.blocks,
    anchors: world.anchors,
    picked: world.picked,
    restores: world.restores,
    settleRestores() {
      if (world.areRestoresSettled) {
        return;
      }
      world.areRestoresSettled = true;
      world.settledListeners.tell(null);
    },
    changeBase(scope) {
      world.scope = scope;
      world.baseListeners.tell(scope);
    },
    setWhere(where) {
      world.where = where;
      world.whereListeners.tell(where);
    },
    hintsShown: () => world.hintsShown,
    pressCapture(keys) {
      if (normalVimKeys(keys) === normalVimKeys('<Esc>')) {
        throw new Error(
          'part harness: pressCapture never gets <Esc>; the engine cancels on Esc, so call cancelCapture',
        );
      }
      takeCapture(world).onKey(keys);
    },
    cancelCapture() {
      takeCapture(world).onCancel();
    },
    isCapturing: () => world.capture !== null,
    mode(id) {
      const live = world.liveModes.find((entry) => entry.id === id)?.added;
      if (live === undefined || live === null) {
        throw new Error(`part harness: no live mode ${id}`);
      }
      return live;
    },
    modeContext(id) {
      const live = world.liveModes.find((entry) => entry.id === id);
      if (live === undefined) {
        throw new Error(`part harness: no live mode ${id}`);
      }
      return live.context;
    },
    modeCount(id) {
      const live = world.liveModes.find((entry) => entry.id === id);
      if (live === undefined) {
        throw new Error(`part harness: no live mode ${id}`);
      }
      return live.count;
    },
    setSideBarShown(isShown) {
      world.isSideBarShown = isShown;
    },
    scope: () => world.scope,
    outerPanes: () => world.outerPanes,
    focusTarget: () => world.focusTarget,
    send(message, data) {
      record.channelListeners.get(message)?.tell(data);
    },
    fireWindow(type, event = { type }) {
      fireWindowListeners(type, event);
    },
    showLayouts: record.shows.tell,
    pushSettings(settings) {
      record.settings = settings;
      record.settingsListeners.tell(settings);
    },
    pushKeymap(keymap) {
      world.keymap = keymap;
      world.keymapListeners.tell(keymap);
    },
  };
}

// The data of each event `harness` holds as emitted under `qualifiedEvent`.
export function dataEmitted(
  harness: Pick<PartHarness<unknown>, 'emitted'>,
  qualifiedEvent: string,
): unknown[] {
  return harness.emitted
    .filter(({ event }) => event === qualifiedEvent)
    .map(({ data }) => data);
}

export function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((settled, failed) => {
    resolve = settled;
    reject = failed;
  });
  return { promise, resolve, reject };
}

// An editor host that counts the editors it holds live and every one it made,
// boxes and document editors alike; `type` edits the last one made, and
// `typeDocument` the last document editor made; `exCommands` counts the live
// ex command definitions. After `stop()`, `live` cannot fail, as the
// per-plugin view destroys what the part left: it is only meaningful mid-life.
export function countingEditors() {
  let live = 0;
  let made = 0;
  let exCommands = 0;
  let type: (text: string) => void = () => undefined;
  let typeDocument: (text: string) => void = () => undefined;
  const host: EditorHost = {
    create(_parent, doc, events) {
      live += 1;
      made += 1;
      type = (text) => events.changed(text);
      return {
        text: () => doc,
        setText() {},
        insert() {},
        charBeforeCursor: () => '',
        focus() {},
        blur() {},
        destroy() {
          live -= 1;
        },
      };
    },
    createDocument(_parent, doc, _options, events) {
      live += 1;
      made += 1;
      let text = doc;
      typeDocument = (typed) => {
        text = typed;
        events.changed(typed);
      };
      type = typeDocument;
      return {
        text: () => text,
        setText(next) {
          text = next;
        },
        insert() {},
        charBeforeCursor: () => '',
        focus() {},
        blur() {},
        destroy() {
          live -= 1;
        },
        goToLine() {},
        scrollBy: () =>
          Promise.resolve({
            moved: false,
            atEnd: true,
            cursorMoved: false,
            top: { line: 1, cut: false },
          }),
      };
    },
    contains: () => false,
    takesChordKey: () => false,
    typeInto() {},
    onPendingKeys: () => ({ dispose() {} }),
    cancelPendingKeys() {},
    defineEx() {
      exCommands += 1;
      let isDisposed = false;
      return {
        dispose() {
          if (!isDisposed) {
            isDisposed = true;
            exCommands -= 1;
          }
        },
      };
    },
    setKeymap() {},
  };
  return {
    host,
    live: () => live,
    made: () => made,
    exCommands: () => exCommands,
    type: (text: string) => type(text),
    typeDocument: (text: string) => typeDocument(text),
  };
}
