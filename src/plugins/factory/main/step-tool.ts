import { isJsonObject, type JsonObject } from '../../../shared/json';
import {
  type AgentSession,
  errorResult,
  textResult,
  type ToolDefinition,
  type ToolSession,
} from '../../sessions/contract';
import {
  type FactoryState,
  type FactoryStepReport,
  REPORT_FACTORY_STEP_TOOL_NAME,
} from '../contract';

// Contract C: the apply session reports each decision's result.
export const REPORT_FACTORY_STEP_TOOL: ToolDefinition = {
  name: REPORT_FACTORY_STEP_TOOL_NAME,
  description:
    "Report one decision's result while applying Factory decisions: done with the commit sha or the place it went, or failed with the error, in one line. Call it once per decision in the decisions file, as each one finishes. Only the apply session Factory started may call it.",
  inputSchema: {
    type: 'object',
    properties: {
      factory: { type: 'string' },
      slug: { type: 'string' },
      result: { type: 'string', enum: ['done', 'failed'] },
      detail: { type: 'string' },
    },
    required: ['factory', 'slug', 'result', 'detail'],
    additionalProperties: false,
  },
};

// `apply` is the stored apply, read at each call; `hostSessionOf` a row's host session id, null when sessions holds
// no such row; `record` records one step, resolving to its refusal or null.
export interface StepToolDeps {
  apply(): FactoryState['apply'];
  hostSessionOf(rowId: string): string | null;
  record(step: FactoryStepReport): string | null;
}

// Whether `session` is the running apply's: its row is the apply's, or its host session is the apply row's.
function isApplySession(deps: StepToolDeps, session: AgentSession): boolean {
  const { phase, sessionRow } = deps.apply();
  if (phase !== 'running' || sessionRow === null) {
    return false;
  }
  const { rowId, sessionId } = session.info;
  const isApplyRow = rowId !== null && rowId === sessionRow;
  const isApplyHost =
    sessionId !== null && sessionId === deps.hostSessionOf(sessionRow);
  return isApplyRow || isApplyHost;
}

// The `start` Factory hands sessions' `contributeTools` with `REPORT_FACTORY_STEP_TOOL`. It answers only the running
// apply's session, recording nothing for any other.
export function startStepTool(
  deps: StepToolDeps,
): (session: AgentSession) => ToolSession {
  return (session) => ({
    async call(name, args) {
      if (name !== REPORT_FACTORY_STEP_TOOL.name) {
        throw new Error(`no factory tool "${name}"`);
      }
      if (!isApplySession(deps, session)) {
        return errorResult(
          `${REPORT_FACTORY_STEP_TOOL.name} answers only the apply session Factory started.`,
        );
      }
      const named: JsonObject = isJsonObject(args) ? args : {};
      const refusal = deps.record({
        factory: named.factory,
        slug: named.slug,
        result: named.result,
        detail: named.detail,
      } as FactoryStepReport);
      return refusal === null ? textResult('Recorded.') : errorResult(refusal);
    },
    end: () => undefined,
  });
}
