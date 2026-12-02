import type {
  AgentFormRouting,
  HeldAgentForm,
} from '../../contracts/agent-forms';
import type { Disposable } from '../../contracts/disposable';
import type { PresenterRoute } from '../../contracts/presenter-route';

// The two members of sessions' main exports that routing reads; sessions' exports satisfy it.
export interface PresenterRoutes {
  presenterOf(ownerSessionId: string): PresenterRoute | null;
  onPresenterChanged(listener: () => void): Disposable;
}

// An agent form type's routing over the sessions' presenter routes: an owner
// with a route shows its forms in the route's `presentIn` under
// `label(owner)`, held for review while `hold` says so (never without it). A
// change hears every route change and, when given, every `onHoldChanged`;
// `held` passes each held form on.
export function presenterRouting<Form>(deps: {
  routes: PresenterRoutes;
  label(ownerSessionId: string): string;
  hold?(route: PresenterRoute): boolean;
  held?(form: HeldAgentForm<Form>): void;
  onHoldChanged?(listener: () => void): Disposable;
}): AgentFormRouting<Form> {
  return {
    routeOf: (ownerSessionId) => {
      const route = deps.routes.presenterOf(ownerSessionId);
      if (route === null) {
        return null;
      }
      return {
        presentIn: route.presentIn,
        label: deps.label(ownerSessionId),
        hold: deps.hold?.(route) ?? false,
      };
    },
    onChanged: (listener) => {
      const subscriptions = [
        deps.routes.onPresenterChanged(listener),
        ...(deps.onHoldChanged === undefined
          ? []
          : [deps.onHoldChanged(listener)]),
      ];
      return {
        dispose: () => {
          for (const subscription of subscriptions) {
            subscription.dispose();
          }
        },
      };
    },
    held: (form) => deps.held?.(form),
  };
}
