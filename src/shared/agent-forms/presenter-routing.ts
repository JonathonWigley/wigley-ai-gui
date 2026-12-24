import type {
  AgentFormRouting,
  HeldAgentAnswers,
  HeldAgentForm,
} from '../../contracts/agent-forms';
import type { Disposable } from '../../contracts/disposable';
import type { PresenterRoute } from '../../contracts/presenter-route';

// The two members of sessions' main exports that routing reads; sessions' exports satisfy it.
export interface PresenterRoutes {
  presenterOf(ownerSessionId: string): PresenterRoute | null;
  onPresenterChanged(
    listener: (change: { removed: boolean }) => void,
  ): Disposable;
}

// An agent form type's routing over the sessions' presenter routes: an owner
// with a route shows its forms in the route's `presentIn` under
// `label(owner)`, held for review while `hold` says so, and its user's submit
// held for review while `holdAnswers` says so (never without either). A
// change hears every route change and, when given, every `onHoldChanged`;
// `held` passes each held form on, and `answersHeld` each held submit. A
// route's removal is no change: its plugin is stopping, as at quit, where
// managers stops first, and a form freed then would be saved as freed.
export function presenterRouting<Form, Body = unknown>(deps: {
  routes: PresenterRoutes;
  label(ownerSessionId: string): string;
  hold?(route: PresenterRoute): boolean;
  held?(form: HeldAgentForm<Form>): void;
  onHoldChanged?(listener: () => void): Disposable;
  holdAnswers?(route: PresenterRoute): boolean;
  answersHeld?(answers: HeldAgentAnswers<Form, Body>): void;
}): AgentFormRouting<Form, Body> {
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
        holdAnswers: deps.holdAnswers?.(route) ?? false,
      };
    },
    onChanged: (listener) => {
      const subscriptions = [
        deps.routes.onPresenterChanged(({ removed }) => {
          if (!removed) {
            listener();
          }
        }),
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
    answersHeld: (answers) => deps.answersHeld?.(answers),
  };
}
