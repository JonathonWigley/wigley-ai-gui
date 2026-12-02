import {
  RETRO_TRIGGERS,
  type RetroContribution,
  type RetroTrigger,
} from '../../../contracts/contributions';
import { isJsonObject, isNonEmptyString } from '../../../shared/json';
import { placeholderReasons } from '../../../shared/placeholder-reasons';
import type { FeatureReader } from '../../contributions/contract';
import { REQUEST_PLACEHOLDER, SESSIONS_PLACEHOLDER } from './retro-queue';

const TRIGGERS: readonly RetroTrigger[] = RETRO_TRIGGERS;

function isTriggerList(on: unknown): on is RetroTrigger[] {
  return (
    Array.isArray(on) &&
    on.length > 0 &&
    on.every((each) => TRIGGERS.includes(each as RetroTrigger)) &&
    new Set(on).size === on.length
  );
}

// What is wrong with a command's optional `{request}`: it may stand at most once, and after `{sessions}`.
function requestReasons(command: unknown): string[] {
  if (!isNonEmptyString(command)) {
    return [];
  }
  const requestCount = command.split(REQUEST_PLACEHOLDER).length - 1;
  const reasons =
    requestCount > 1
      ? [
          `command: holds ${REQUEST_PLACEHOLDER} ${requestCount} times, not at most once`,
        ]
      : [];
  const sessionsIndex = command.indexOf(SESSIONS_PLACEHOLDER);
  const isBeforeSessions =
    requestCount > 0 &&
    sessionsIndex !== -1 &&
    command.indexOf(REQUEST_PLACEHOLDER) < sessionsIndex;
  if (isBeforeSessions) {
    reasons.push(
      `command: has ${REQUEST_PLACEHOLDER} before ${SESSIONS_PLACEHOLDER}`,
    );
  }
  return reasons;
}

// The `retro` section of `auri.json`: its `label`, `command`, `folder` and `on`, with every other key dropped.
export const retroReader: FeatureReader<RetroContribution> = {
  label: 'Retro',
  read(section) {
    if (!isJsonObject(section)) {
      return { ok: false, reasons: ['"retro" is not an object'] };
    }
    const { label, command, folder, on } = section;
    const reasons = [
      ...placeholderReasons('command', command, SESSIONS_PLACEHOLDER),
      ...requestReasons(command),
    ];
    if (!isNonEmptyString(folder)) {
      reasons.push('folder: not a non-empty string');
    }
    if (!isTriggerList(on)) {
      reasons.push(
        'on: not a list of close, clear, managerCompaction and asked',
      );
    }
    if (label !== undefined && typeof label !== 'string') {
      reasons.push('label: not a string');
    }
    if (reasons.length > 0) {
      return { ok: false, reasons };
    }
    // Every reason above is empty, so each field holds the type its check read.
    const value: RetroContribution = {
      command: command as string,
      folder: folder as string,
      on: [...(on as RetroTrigger[])],
    };
    return {
      ok: true,
      value: typeof label === 'string' ? { label, ...value } : value,
    };
  },
};
