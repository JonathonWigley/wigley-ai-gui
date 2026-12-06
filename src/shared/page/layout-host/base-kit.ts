import type {
  CommandArg,
  CommandArgShape,
  CommandId,
  CommandKey,
} from '../../../contracts/commands';
import type { Disposable } from '../../../contracts/disposable';
import type { ViewScope } from '../../../contracts/keymap';
import type { PluginLog } from '../../../contracts/log';
import type { MarkdownRenderer } from '../../../contracts/markdown';
import type { OsName } from '../../../contracts/platform';
import type {
  CommandInfo,
  KeyHints,
  PluginCommands,
  PluginManifest,
} from '../../../contracts/plugin';
import type { LayoutState } from '../../../contracts/state';
import { checkCommandArg } from '../../command-args';
import { errorText } from '../../error-text';
import { formatDuration } from '../../format-duration';
import { qualify } from '../../plugin-manifests';
import { appended, element } from '../dom';
import { createMarkdownMount, type MarkdownMount } from '../markdown-mount';
import { textButton } from '../ui/button';
import { card as cardPart, createCollapsibleCard } from '../ui/card';
import { emptyState } from '../ui/empty-state';
import { findingCard } from '../ui/finding-card';
import { icon } from '../ui/icon';
import { kbd } from '../ui/kbd';
import { keyChevron } from '../ui/key-anchors';
import { keyPrompt } from '../ui/key-prompt';
import { memoryReviewCard } from '../ui/memory-review-card';
import { meter } from '../ui/meter';
import { questionCard } from '../ui/question-card';
import { row } from '../ui/row';
import { sectionHeader } from '../ui/section-header';
import { sparkline } from '../ui/sparkline';
import { setDotStatus, statusDot } from '../ui/status-dot';
import { createStepLine, stepCountText, toolCounts } from '../ui/step-line';
import { tag as tagPart } from '../ui/tag';
import { createToolRow } from '../ui/tool-row';
import type { RollbackDeps } from './draw-part';
import type { BaseKit } from './kit';

// What the base kit reads. `keys` is the part of `KeyHints` a kit calls. `scope` is the qualified scope the
// part's keys fire in; null anchors with no scope, so a hint shows in every
// scope, and reads keys in any scope. `commandNamed` turns the owner's short
// command name into its qualified id, null for a name the owner lacks.
// `recordAnchor`, the drawing attempt's, takes each anchor the kit names and
// each slot subscription its layout makes. `state` is what `kit.state` reads.
// `recordMount` takes the kit's markdown mount; left out, nothing disposes it.
// `log` takes the mount's lines; left out, they are dropped.
export interface BaseKitDeps {
  markdown: MarkdownRenderer;
  keys: Pick<KeyHints, 'anchor' | 'keysFor'>;
  commands: KitCommands;
  scope: ViewScope | null;
  commandNamed(short: string): CommandId | null;
  platform: OsName;
  state: LayoutState;
  recordAnchor(anchor: Disposable): void;
  recordMount?(mount: MarkdownMount): void;
  log?: PluginLog;
}

// The page services an owner's base kit reads beside its manifest, its scope
// and the drawing attempt.
export interface OwnerKitServices {
  markdown: MarkdownRenderer;
  keys: BaseKitDeps['keys'];
  commands: KitCommands;
  platform: OsName;
  state: LayoutState;
  log?: PluginLog;
}

// The qualified id of the short command name `short` of the plugin of
// `manifest`; null for a name its manifest lacks.
export function commandNamedIn(
  manifest: Pick<PluginManifest, 'id' | 'commands'>,
): (short: string) => CommandId | null {
  return (short) =>
    Object.hasOwn(manifest.commands, short)
      ? qualify(manifest.id, short)
      : null;
}

// The scope an owner's part keys fire in: a short scope of the owner's,
// qualified with its plugin id, or one already qualified, such as `any`.
export type OwnerScope = string | { qualified: ViewScope };

// The base-kit deps of one part draw by the plugin of `manifest`: its keys in
// `scope` (null for no scope), its short command names read from the
// manifest, and each anchor it names and its markdown mount recorded through
// `rollback`, the drawing attempt's.
export function ownerBaseKitDeps(
  manifest: Pick<PluginManifest, 'id' | 'commands'>,
  services: OwnerKitServices,
  scope: OwnerScope | null,
  rollback: Pick<RollbackDeps, 'recordAnchor'>,
): BaseKitDeps {
  return {
    markdown: services.markdown,
    keys: services.keys,
    commands: services.commands,
    platform: services.platform,
    state: services.state,
    scope: qualifiedScope(manifest.id, scope),
    commandNamed: commandNamedIn(manifest),
    recordAnchor: (anchor) => rollback.recordAnchor(anchor),
    recordMount: (mount) => rollback.recordAnchor(mount),
    log: services.log,
  };
}

function qualifiedScope(
  pluginId: string,
  scope: OwnerScope | null,
): ViewScope | null {
  if (scope === null) {
    return null;
  }
  return typeof scope === 'string' ? qualify(pluginId, scope) : scope.qualified;
}

// The commands a kit's `command` and `button` reach, each read from the
// router's catalog: whether it knows an id, the argument the id declares, and
// running it with `arg`. `run` never throws: a run that cannot start, as a
// served command with no handler, is logged and runs nothing.
export interface KitCommands {
  exists(id: CommandId): boolean;
  argShape(id: CommandId): CommandArgShape | undefined;
  run(id: CommandId, arg?: CommandArg): void;
}

// A runner for the command `qualifiedId` with `arg`, which runs it on each
// call and never on creation. Throws at once for an id the app does not know
// and for an `arg` the command does not declare, so a part asking for either
// fails while it builds.
export function commandRunner(
  qualifiedId: CommandId,
  commands: KitCommands,
  arg?: CommandArg,
): () => void {
  if (!commands.exists(qualifiedId)) {
    throw new Error(`no command ${qualifiedId}`);
  }
  const argProblem = checkCommandArg(
    qualifiedId,
    commands.argShape(qualifiedId),
    arg,
  );
  if (argProblem !== null) {
    throw new Error(argProblem);
  }
  return () => commands.run(qualifiedId, arg);
}

// A plugin's `KitCommands`: `exists` and `argShape` read `api.keys.command`,
// and `run` runs through `api.commands`, logging under the plugin a run that
// throws at the call.
export function kitCommandsOf(api: {
  keys: { command(id: CommandId): CommandInfo | undefined };
  commands: Pick<PluginCommands, 'run'>;
  services: { log: PluginLog };
}): KitCommands {
  return {
    exists: (id) => api.keys.command(id) !== undefined,
    argShape: (id) => api.keys.command(id)?.arg,
    run(id, arg) {
      runLogged(id, api.services.log, () =>
        arg === undefined
          ? api.commands.run(id)
          : api.commands.run({ id }, arg),
      );
    },
  };
}

// Runs a typed command key for a plugin page, from a click or from the plugin's
// own code such as the workflow engine's stage actions: a throw at the call,
// such as a stale argument, is logged and never leaves the caller.
export function keyRunner(
  commands: Pick<PluginCommands, 'run'>,
  log: PluginLog,
): <A>(key: CommandKey<A>, arg: A) => void {
  return (key, arg) => runLogged(key.id, log, () => commands.run(key, arg));
}

// Starts `run` and voids its promise, which the command core settles and logs;
// a throw at the call logs `command <id> failed: <error text>`.
export function runLogged(
  id: CommandId,
  log: PluginLog,
  run: () => Promise<unknown>,
): void {
  try {
    void run();
  } catch (error) {
    log(`command ${id} failed: ${errorText(error)}`);
  }
}

// The parts every owner's layout draws with, so an owner makes one per part
// draw. It holds one markdown mount, made on its first markdown draw and
// handed to `deps.recordMount` then; it builds nothing else until a member is
// called. `state.read(id).on` hands its subscription to `deps.recordAnchor`,
// so a layout holds no handle.
export function createBaseKit(deps: BaseKitDeps): BaseKit {
  const keysFor = (id: CommandId, arg?: CommandArg) =>
    deps.keys.keysFor(id, deps.scope ?? undefined, undefined, arg);
  // A name holding a `.` is a qualified id, anchored whether or not a plugin
  // registers it yet, so a command registered after the draw fills its hint.
  const hintedId = (name: string) =>
    name.includes('.') ? name : deps.commandNamed(name);
  // As `hintedId`, null for a qualified id the app does not serve now.
  const registeredId = (name: string) => {
    const id = hintedId(name);
    return id === name && !deps.commands.exists(name) ? null : id;
  };
  let markdownMount: MarkdownMount | null = null;
  const drawMarkdown = (
    target: HTMLElement,
    html: string,
    liveFences = true,
  ) => {
    if (markdownMount === null) {
      markdownMount = createMarkdownMount(deps.markdown, deps.log ?? NO_LOG);
      deps.recordMount?.(markdownMount);
    }
    markdownMount.draw(target, html, { liveFences });
  };
  const kit: BaseKit = {
    el(parent, tagName, className = '', text) {
      return appended(
        parent,
        element(tagName as keyof HTMLElementTagNameMap, className, text),
      );
    },
    markdown(parent, text, className = '', options = {}) {
      const node = appended(parent, element('div', className));
      drawMarkdown(node, deps.markdown.block(text), options.liveFences);
      return node;
    },
    inlineMarkdown(parent, text, className = '') {
      const node = appended(parent, element('span', className));
      drawMarkdown(node, deps.markdown.inline(text));
      return node;
    },
    section(parent, label, text) {
      if (text.trim() === '') {
        return null;
      }
      const section = appended(parent, element('section', 'context'));
      const body = element('div', 'context-body md');
      section.append(sectionHeader(label), body);
      drawMarkdown(body, deps.markdown.block(text));
      return section;
    },
    keys(command, arg) {
      const id = registeredId(command);
      return id === null ? null : keysFor(id, arg);
    },
    keyHint(parent, command, options = {}) {
      const node = appended(parent, element('span', options.className ?? ''));
      const id = hintedId(command);
      if (id !== null) {
        const anchor = deps.keys.anchor(
          node,
          id,
          anchorOptions(deps.scope, options),
        );
        deps.recordAnchor(anchor);
      }
      return node;
    },
    command: (qualifiedId, arg) =>
      commandRunner(qualifiedId, deps.commands, arg),
    keysFor: (qualifiedId, arg) => keysFor(qualifiedId, arg),
    card(parent, className = '') {
      const node = cardPart();
      if (className !== '') {
        node.className = `${node.className} ${className}`;
      }
      return appended(parent, node);
    },
    tag: (parent, text, tone) => appended(parent, tagPart(text, tone)),
    kbd: (parent, keys) => appended(parent, kbd(keys, deps.platform)),
    button(parent, label, command, options = {}) {
      const run = commandRunner(command, deps.commands, options.arg);
      const keys = options.keys ?? null;
      return appended(
        parent,
        textButton(label, run, {
          variant: options.variant,
          hint: keys === null ? null : kbd(keys, deps.platform),
        }),
      );
    },
    sectionHeader: (parent, text) => appended(parent, sectionHeader(text)),
    statusDot: (parent, status) => appended(parent, statusDot(status)),
    setDotStatus: (dot, status) => setDotStatus(dot, status),
    meter: (parent, percent, tone) => appended(parent, meter(percent, tone)),
    sparkline: (parent, values, tone) =>
      appended(parent, sparkline(values, tone)),
    findingCard: (parent, input) => appended(parent, findingCard(input)),
    memoryReviewCard: (parent, input) =>
      appended(
        parent,
        memoryReviewCard(input, {
          inlineMarkdown: (target, text) => kit.inlineMarkdown(target, text),
          markdown: (target, text) =>
            kit.markdown(target, text, '', { liveFences: false }),
        }),
      ),
    stepLine(parent, input, options = {}) {
      const line = createStepLine(input, options, {
        toolRow: (rows, call) => kit.toolRow(rows, call),
      });
      parent.append(line.element);
      return line;
    },
    toolRow(parent, call) {
      const toolRow = createToolRow(call, {
        collapsible: createCollapsibleCard,
      });
      parent.append(toolRow.element);
      return toolRow;
    },
    questionCard: (parent, input) =>
      appended(
        parent,
        questionCard(input, {
          inlineMarkdown: (target, text) => kit.inlineMarkdown(target, text),
          markdown: (target, text) =>
            kit.markdown(target, text, '', { liveFences: false }),
        }),
      ),
    stepCount: (count) => stepCountText(count),
    toolCounts: (names) => toolCounts(names),
    row: (parent, options) => appended(parent, row(options)),
    emptyState: (parent, text, hint) =>
      appended(parent, emptyState(text, hint)),
    keyPrompt: (parent, keys, label) =>
      appended(parent, keyPrompt(keys, deps.platform, label)),
    icon(parent, name, className = '') {
      const node = icon(name);
      const classes = className.split(/\s+/).filter((each) => each !== '');
      node.classList.add(...classes);
      return appended(parent, node);
    },
    chevron: (parent, text) => appended(parent, keyChevron(text)),
    edge(parent, command, options) {
      const edge = appended(parent, element('span', 'ui-key-edge'));
      const chevron = options.chevron ?? (options.side === 'start' ? '‹' : '›');
      const hintOptions =
        options.label === undefined ? {} : { label: options.label };
      if (options.side === 'start') {
        kit.chevron(edge, chevron);
      }
      kit.keyHint(edge, command, hintOptions);
      if (options.side === 'end') {
        kit.chevron(edge, chevron);
      }
      return edge;
    },
    rowTrailing: (parentRow) =>
      appended(parentRow, element('span', 'ui-row-trailing')),
    duration: (ms) => formatDuration(ms),
    state: {
      read(id) {
        const reader = deps.state.read(id);
        return {
          get: (key) => reader.get(key),
          on(listener) {
            deps.recordAnchor(reader.on(listener));
          },
        };
      },
    },
  };
  return kit;
}

const NO_LOG: PluginLog = () => undefined;

// The anchor options for `scope`: no scope option when null, and no label or
// arg option when left out.
function anchorOptions(
  scope: ViewScope | null,
  { label, arg }: { label?: boolean | string; arg?: CommandArg },
): { scope?: ViewScope; label?: boolean | string; arg?: CommandArg } {
  return {
    ...(scope === null ? {} : { scope }),
    ...(label === undefined ? {} : { label }),
    ...(arg === undefined ? {} : { arg }),
  };
}
