import type { AgentHarnessInfo } from '../../../contracts/agent';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import { harnessLabel } from '../../../shared/agent-harness-label';
import { callEach } from '../../../shared/call-each';
import type { DrawnPart } from '../../../shared/page/layout-host/draw-part';
import { createSessionTags } from '../../../shared/page/session-tags';
import type { RowTag } from '../../sessions/contract';
import type { ChatSidePart } from '../contract';
import type {
  ComposerInput,
  PartView,
  SessionFactsInput,
} from '../layouts/layout';
import {
  type ChatLayouts,
  chatPartDraws,
  surfaceBaseKit,
  type SurfaceKitDeps,
} from './chat-layouts';
import { modelEffortText } from './composer-input';
import { displayPath } from './start-prompt-items';

// A session's facts from chat's own state: the Session facts but the header's
// tags, which other plugins set.
export type SessionFacts = Omit<SessionFactsInput, 'tags'>;

// A session's facts for the Session section, read live.
export interface SessionFactsSource {
  input(): SessionFacts;
  onChanged(listener: () => void): Disposable;
}

// The Session part, and `setHeaderTag`, chat's export that puts other plugins'
// tags on its header. `forget` drops a session's header tags and its hubs'
// redraws when its row leaves, so a row id that comes back starts with none.
export interface SessionPartHandle {
  part: ChatSidePart;
  setHeaderTag(sessionId: string, sourceId: string, tag: RowTag | null): void;
  forget(sessionId: string): void;
}

interface DrawnFacts {
  element: HTMLElement;
  view: PartView<SessionFactsInput>;
}

// The Session facts, from chat's own state: the repo, the branch when there is
// one, the folder with the home folder as `~`, the worktrees the agents wrote
// in, the harness's id and its label in `harnesses` (when it is not
// registered, `harnessLabel`'s stand-in label, else the id), and the model and effort when the session declares a model
// control.
export function sessionFactsOf(
  input: ComposerInput,
  place: { projectDir: string; worktrees: readonly string[]; harness: string },
  deps: {
    homeDir: string;
    paths: Paths;
    harnesses: ReadonlyMap<string, AgentHarnessInfo>;
  },
): SessionFacts {
  return {
    repo: input.repo,
    branch: input.branch,
    folder: displayPath(place.projectDir, deps.homeDir, deps.paths),
    worktrees: place.worktrees,
    harness: place.harness,
    harnessLabel: harnessLabel(deps.harnesses, place.harness),
    modelEffort:
      input.modelEffort === null ? null : modelEffortText(input.modelEffort),
  };
}

// The session hub's Session part, first in the hub: the `sessionFacts` layout
// part over the source's facts and the header's tags, updated in place on each
// change of either, else drawn again; once an `update` throws, the part draws
// with `default` until the layouts change. A session with no source draws
// nothing. The header's tags live for the page, whether or not a hub shows
// them.
export function createSessionPart(
  deps: SurfaceKitDeps & {
    layouts: ChatLayouts;
    log: PluginLog;
    sourceOf(sessionId: string): SessionFactsSource | null;
  },
): SessionPartHandle {
  const draws = chatPartDraws(deps.layouts, 'sessionFacts', deps.log);
  const headerTags = createSessionTags();
  // Each built header's redraw, by its session.
  const redraws = new Map<string, Set<() => void>>();
  const part: ChatSidePart = {
    id: 'chat.session',
    title: 'Session',
    order: 0,
    build(parent, sessionId) {
      const source = deps.sourceOf(sessionId);
      if (source === null) {
        return {};
      }
      const inputOf = (): SessionFactsInput => ({
        ...source.input(),
        tags: headerTags.tagsOf(sessionId),
      });
      const draw = (input: SessionFactsInput): DrawnPart<DrawnFacts> =>
        draws.draw(parent, (builder, at, rollback) => {
          const view = builder(
            at,
            input,
            surfaceBaseKit(deps, 'chat', rollback),
          );
          return { element: view.element, view };
        });
      const clear = (shown: DrawnPart<DrawnFacts>) => {
        shown.built.element.remove();
        shown.dispose();
      };
      let drawn = draw(inputOf());
      const redraw = () => {
        const input = inputOf();
        if (draws.update(drawn, input) !== 'ran') {
          const next = draw(input);
          clear(drawn);
          drawn = next;
        }
      };
      const subscription = source.onChanged(redraw);
      const sessionRedraws = redraws.get(sessionId) ?? new Set<() => void>();
      sessionRedraws.add(redraw);
      redraws.set(sessionId, sessionRedraws);
      return {
        dispose() {
          sessionRedraws.delete(redraw);
          if (
            sessionRedraws.size === 0 &&
            redraws.get(sessionId) === sessionRedraws
          ) {
            redraws.delete(sessionId);
          }
          callEach<() => void>(
            [() => subscription.dispose(), () => clear(drawn)],
            (step) => step(),
          );
        },
      };
    },
  };
  return {
    part,
    setHeaderTag(sessionId, sourceId, tag) {
      if (headerTags.set(sessionId, sourceId, tag)) {
        callEach([...(redraws.get(sessionId) ?? [])], (redraw) => redraw());
      }
    },
    forget(sessionId) {
      headerTags.forget(sessionId);
      redraws.delete(sessionId);
    },
  };
}
