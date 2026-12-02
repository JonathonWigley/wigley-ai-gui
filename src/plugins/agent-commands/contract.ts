import type { Disposable } from '../../contracts/disposable';
import type { DependencyKey } from '../../contracts/plugin';

// One run_command call of a risky command, as an exemption reads it.
export interface RiskyRun {
  command: string; // the qualified id, as `CommandInfo.id`
  plugin: string; // `CommandInfo.plugin`
  callerSessionId: string; // the app row id of the calling session
  callerIsMainAgent: boolean; // chat's toolCaller named MAIN_AGENT_ID for the call
  targetSessionId: string | null; // run_command's `session`, null when left out
  arg: unknown;
}

// The reason in words when `run` may skip the user's Allow, else null.
export type RiskyExemption = (run: RiskyRun) => string | null;

export interface AgentCommandsMainExports {
  // A plugin adds an exemption to let a narrow kind of risky run skip the user's Allow. Each exemption gives the
  // reason in words, or null. Keep each exemption as narrow as its owner's rule. Exemptions are asked in the order
  // added and the first reason wins; one that throws is logged and counts as null. The `Disposable` removes it.
  addRiskyExemption(exemption: RiskyExemption): Disposable;
}

export const agentCommandsMainKey: DependencyKey<
  AgentCommandsMainExports,
  'main',
  'agent-commands'
> = { id: 'agent-commands', process: 'main' };
