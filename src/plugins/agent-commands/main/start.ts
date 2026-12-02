import type {
  ChannelShape,
  MainApi,
  MainPart,
} from '../../../contracts/plugin';
import { chatMainKey } from '../../chat/contract';
import { formsMainKey } from '../../forms/contract';
import { sessionsMainKey, sessionsRowsSlot } from '../../sessions/contract';
import type { AgentCommandsMainExports, RiskyExemption } from '../contract';
import { agentCommandsManifest } from '../manifest';
import { registerDemoSteps } from './demo-steps';
import { addDriveActions } from './drive-actions';
import {
  AGENT_COMMAND_TOOLS,
  createAgentCommandTools,
  LIST_COMMANDS,
  READ_STATE,
} from './tools';

type AgentCommandsApi = MainApi<typeof agentCommandsManifest, ChannelShape>;

// Contributes `list_commands`, `run_command` and `read_state` to every agent
// session, subagents included, over the command catalog, the rows of
// `sessions.rows`, chat's names, flags and tool callers, forms' confirm, every
// slot and the risky exemptions its dependents add through
// `addRiskyExemption`, each filed with the adding plugin so its stop removes
// it; in a drive run it adds the drive actions that call them. It registers
// the main half of the `agent-commands.confirm` demo step.
export const agentCommandsMainPart: MainPart<typeof agentCommandsManifest> = {
  manifest: agentCommandsManifest,
  start(api: AgentCommandsApi) {
    const sessions = api.dependency(sessionsMainKey);
    const chat = api.dependency(chatMainKey);
    const forms = api.dependency(formsMainKey);
    const rows = api.state.read(sessionsRowsSlot);
    // In the order added; each add is its own registration, so one function added twice is two.
    const exemptions: { exemption: RiskyExemption }[] = [];
    const addRiskyExemption = (exemption: RiskyExemption) => {
      const registration = { exemption };
      exemptions.push(registration);
      return {
        dispose: () => {
          const index = exemptions.indexOf(registration);
          if (index !== -1) {
            exemptions.splice(index, 1);
          }
        },
      };
    };
    const tools = createAgentCommandTools({
      list: () => api.commands.list(),
      runFor: (id, arg, runSessions) =>
        api.commands.runFor(id, arg, runSessions),
      rowIds: () => [...rows.all().keys()],
      senderName: (sessionId) => chat.senderName(sessionId),
      isHeadless: (sessionId) => chat.isHeadless(sessionId),
      isUnattended: (sessionId) => chat.isUnattended(sessionId),
      confirm: (callerId, request, signal, toolUseId) =>
        forms.confirm(callerId, request, signal, toolUseId),
      readAny: (id) => api.state.readAny(id),
      slotIds: () => api.state.slotIds(),
      toolCaller: (sessionId, toolUseId) =>
        chat.toolCaller(sessionId, toolUseId),
      riskyExemptions: () =>
        exemptions.map((registration) => registration.exemption),
      log: api.services.log,
    });
    sessions.contributeTools(
      AGENT_COMMAND_TOOLS,
      (session) => tools(session.id),
      {
        turnRoles: { [READ_STATE]: 'reports', [LIST_COMMANDS]: 'reports' },
      },
    );
    if (api.drive !== null) {
      addDriveActions(api.drive, tools);
    }
    registerDemoSteps(api.services, {
      senderName: (sessionId) => chat.senderName(sessionId),
      list: () => api.commands.list(),
      forms,
      log: api.services.log,
    });
    return {
      commands: {},
      exports: (consumer): AgentCommandsMainExports => ({
        addRiskyExemption: (exemption) =>
          consumer.track(addRiskyExemption(exemption)),
      }),
    };
  },
};
