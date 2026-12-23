import type { OpenFile, OpenFileKind } from '../../contracts/process-inspector';

const LSOF_TYPE_KINDS: Record<string, OpenFileKind> = {
  unix: 'unixSocket',
  PIPE: 'pipe',
  FIFO: 'pipe',
  REG: 'regularFile',
  DIR: 'folder',
};

const THREAD_LINE = /^\s*(\d+)\s+Thread_/;
const FRAME_LINE = /^[\s+!:|]*(\d+)\s+(.+)$/;

const GREP_NAMES: readonly string[] = ['grep', 'egrep', 'fgrep'];
const RECURSIVE_FLAGS: readonly string[] = [
  '--recursive',
  '--dereference-recursive',
];
const RECURSIVE_SHORT_FLAGS = /^-[A-Za-z]*[rR]/;
const SKIPPING_OPTIONS = /^(--(inc|exc|dev|dir)|-[A-Za-z0-9]*[dD])/;
const PATTERN_OPTIONS = /^(--(reg|fi)|-[A-Za-z0-9]*[ef])/;
const UNREAD_OPERAND_MARKS: readonly string[] = ['-', '--'];

export function parseOpenFiles(stdout: string): OpenFile[] {
  const files: OpenFile[] = [];
  let pid = 0;
  let type = '';
  for (const line of stdout.split('\n')) {
    const field = line.charAt(0);
    const value = line.slice(1);
    if (field === 'p') {
      pid = Number(value);
    } else if (field === 'f') {
      type = '';
      files.push({ pid, fd: Number(value), kind: 'other', name: '' });
    } else if (field === 't') {
      type = value;
    } else if (field === 'n') {
      const file = files[files.length - 1];
      file.name = value;
      file.kind = openFileKind(type, value);
    }
  }
  return files;
}

export function parseMainThreadCall(stdout: string): string | null {
  const lines = stdout.split('\n');
  const graphStart = lines.indexOf('Call graph:');
  if (graphStart === -1) {
    return null;
  }
  const [threadLine = '', ...frameLines] = lines.slice(graphStart + 1);
  if (frameLines.some((line) => THREAD_LINE.test(line))) {
    return null;
  }
  const thread = THREAD_LINE.exec(threadLine);
  if (thread === null || !threadLine.includes('com.apple.main-thread')) {
    return null;
  }
  const [, threadCount] = thread;
  let deepestFrame: string | null = null;
  for (const line of frameLines) {
    const frame = FRAME_LINE.exec(line);
    if (frame === null) {
      break;
    }
    const [, frameCount, text] = frame;
    if (frameCount !== threadCount) {
      return null;
    }
    deepestFrame = text;
  }
  if (deepestFrame === null) {
    return null;
  }
  const [functionName] = deepestFrame.split('  (in ');
  return functionName.replace(/^_+/, '').replace(/_nocancel$/, '');
}

export function parseRecursiveGrepPaths(commandLine: string): string[] | null {
  const trimmed = commandLine.trim();
  const [program, ...words] = trimmed.split(/\s+/);
  const isGrep = GREP_NAMES.includes(
    program.slice(program.lastIndexOf('/') + 1),
  );
  const isRecursive = words.some(
    (word) =>
      RECURSIVE_FLAGS.includes(word) || RECURSIVE_SHORT_FLAGS.test(word),
  );
  const mayHoldAnEmptyWord = trimmed.includes('  ');
  const mayLeavePathsUnopened = words.some(
    (word) =>
      SKIPPING_OPTIONS.test(word) || UNREAD_OPERAND_MARKS.includes(word),
  );
  if (!isGrep || !isRecursive || mayHoldAnEmptyWord || mayLeavePathsUnopened) {
    return null;
  }
  const operands = words.filter((word) => !word.startsWith('-'));
  const namesNoPath =
    operands.length === 1 &&
    !words.some((word) => PATTERN_OPTIONS.test(word));
  return namesNoPath ? ['.'] : operands;
}

export function parseWorkingFolder(stdout: string): string | null {
  const nameLine = stdout.split('\n').find((line) => line.startsWith('n'));
  return nameLine === undefined ? null : nameLine.slice(1);
}

function openFileKind(type: string, name: string): OpenFileKind {
  if (type === 'CHR' && name === '/dev/null') {
    return 'nullDevice';
  }
  return Object.hasOwn(LSOF_TYPE_KINDS, type) ? LSOF_TYPE_KINDS[type] : 'other';
}
