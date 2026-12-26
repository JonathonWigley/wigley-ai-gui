import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AGENT_PLUGIN_FOLDER,
  AGENT_PLUGIN_NAME,
  AGENT_SERVER_NAME,
  agentPluginDir,
  claudePluginToolName,
} from './agent-plugin';
import { posixPaths } from './paths/posix-paths';
import { windowsPaths } from './paths/windows-paths';

interface McpServerEntry {
  args: string[];
  cwd?: string;
  tool_timeout_sec?: number;
}

interface PluginManifest {
  name: string;
  skills?: string;
  mcpServers: Record<string, McpServerEntry>;
}

interface HookEntry {
  matcher?: string;
  hooks: { type: string; command: string; timeout: number }[];
}

interface HooksFile {
  hooks: Record<string, HookEntry[]>;
}

// Read from the repo folder the suite runs in.
function readJson<T>(file: string): T {
  return JSON.parse(
    readFileSync(path.join(AGENT_PLUGIN_FOLDER, file), 'utf8'),
  ) as T;
}

describe('claudePluginToolName', () => {
  it.each([
    {
      plugin: 'auri',
      server: 'auri',
      tool: 'permission_prompt',
      expected: 'mcp__plugin_auri_auri__permission_prompt',
    },
    {
      plugin: 'wigley',
      server: 'wigley-forms',
      tool: 'ask_round',
      expected: 'mcp__plugin_wigley_wigley-forms__ask_round',
    },
  ])(
    'claudePluginToolName_JoinsPluginServerAndTool: $expected',
    ({ plugin, server, tool, expected }) => {
      expect(claudePluginToolName(plugin, server, tool)).toBe(expected);
    },
  );
});

describe('agentPluginDir', () => {
  it.each([
    { paths: posixPaths, appDir: '/app', expected: '/app/agent-plugin' },
    {
      paths: windowsPaths,
      appDir: 'C:\\Program Files\\Auri\\resources',
      expected: 'C:\\Program Files\\Auri\\resources\\agent-plugin',
    },
  ])(
    'agentPluginDir_JoinsTheFolderName: $expected',
    ({ paths, appDir, expected }) => {
      expect(agentPluginDir(appDir, paths)).toBe(expected);
    },
  );
});

describe('the agent plugin folder', () => {
  it('agentPluginManifests_NameTheConstants', () => {
    const claude = readJson<PluginManifest>('.claude-plugin/plugin.json');
    const codex = readJson<PluginManifest>('.codex-plugin/plugin.json');

    for (const manifest of [claude, codex]) {
      expect(manifest.name).toBe(AGENT_PLUGIN_NAME);
      expect(Object.keys(manifest.mcpServers)).toEqual([AGENT_SERVER_NAME]);
    }
    expect(claude.mcpServers[AGENT_SERVER_NAME].args).toEqual([
      '${CLAUDE_PLUGIN_ROOT}/scripts/relay/relay.py',
    ]);
    const codexServer = codex.mcpServers[AGENT_SERVER_NAME];
    expect(codex.skills).toBe('./skills/');
    expect(codexServer.cwd).toBe('.');
    expect(codexServer.tool_timeout_sec).toBe(330);
    expect(codexServer.args).toEqual(['./scripts/relay/relay.py']);
    expect(
      existsSync(path.join(AGENT_PLUGIN_FOLDER, 'scripts/relay/relay.py')),
    ).toBe(true);
  });

  // Each hook the plugin ships; `mode` is the script's one argument, '' for none.
  // Every command ends `|| true`: a script missing from a live session's copy
  // of the plugin exits 2, which would block that session's calls.
  const HOOK_ROWS = [
    {
      event: 'PreToolUse',
      matcher: 'Edit|Write|MultiEdit|NotebookEdit|Bash',
      script: 'scripts/board/hook.py',
      mode: 'pre',
      timeout: 5,
    },
    {
      event: 'PostToolUse',
      matcher: 'Edit|Write|MultiEdit|NotebookEdit',
      script: 'scripts/board/hook.py',
      mode: 'post',
      timeout: 5,
    },
    {
      event: 'PostToolUse',
      matcher: undefined,
      script: 'scripts/pauses/hook.py',
      mode: '',
      timeout: 5,
    },
    {
      event: 'PostToolUseFailure',
      matcher: undefined,
      script: 'scripts/pauses/hook.py',
      mode: '',
      timeout: 5,
    },
    {
      event: 'PreToolUse',
      matcher: 'Bash',
      script: 'scripts/checks/hook.py',
      mode: '',
      timeout: 5,
    },
    {
      event: 'PreToolUse',
      matcher: 'Edit|Write|MultiEdit|NotebookEdit',
      script: 'scripts/checklist/hook.py',
      mode: 'edit',
      timeout: 5,
    },
    {
      event: 'PreToolUse',
      matcher: 'Bash',
      script: 'scripts/checklist/hook.py',
      mode: 'bash',
      timeout: 5,
    },
    {
      event: 'PreToolUse',
      matcher: 'AskUserQuestion',
      script: 'scripts/ask-user-question/hook.py',
      mode: '',
      timeout: 5,
    },
    {
      event: 'PreToolUse',
      matcher: 'Agent|Monitor',
      script: 'scripts/agent-guard/hook.py',
      mode: '',
      timeout: 5,
    },
    {
      event: 'PreToolUse',
      matcher: 'Bash',
      script: 'scripts/agent-guard/hook.py',
      mode: '',
      timeout: 5,
    },
    {
      event: 'PreToolUse',
      matcher: 'Edit|Write|MultiEdit|NotebookEdit',
      script: 'scripts/agent-guard/hook.py',
      mode: '',
      timeout: 5,
    },
    {
      event: 'PreToolUse',
      matcher: 'Read|Grep|Glob|WebSearch|WebFetch',
      script: 'scripts/agent-guard/hook.py',
      mode: '',
      timeout: 5,
    },
    {
      event: 'PreToolUse',
      matcher: 'mcp__plugin_auri_auri__ask_round',
      script: 'scripts/look-checks/hook.py',
      mode: '',
      timeout: 5,
    },
    {
      event: 'Stop',
      matcher: undefined,
      script: 'scripts/checklist/hook.py',
      mode: 'stop',
      timeout: 5,
    },
    {
      event: 'Stop',
      matcher: undefined,
      script: 'scripts/hold-reminder/hook.py',
      mode: 'stop',
      timeout: 5,
    },
    {
      event: 'Stop',
      matcher: undefined,
      script: 'scripts/completion-check/hook.py',
      mode: 'stop',
      timeout: 5,
    },
    {
      event: 'Stop',
      matcher: undefined,
      script: 'scripts/route-gate/hook.py',
      mode: 'stop',
      timeout: 5,
    },
    {
      event: 'Stop',
      matcher: undefined,
      script: 'scripts/stop-gate/hook.py',
      mode: 'stop',
      timeout: 5,
    },
    {
      event: 'PermissionDenied',
      matcher: undefined,
      script: 'scripts/approval-stop/hook.py',
      mode: 'denied',
      timeout: 5,
    },
    {
      event: 'Stop',
      matcher: undefined,
      script: 'scripts/approval-stop/hook.py',
      mode: 'stop',
      timeout: 5,
    },
    {
      event: 'Stop',
      matcher: undefined,
      script: 'scripts/stale-list-gate/hook.py',
      mode: 'stop',
      timeout: 5,
    },
    {
      event: 'PreCompact',
      matcher: undefined,
      script: 'scripts/precompact/hook.py',
      mode: '',
      timeout: 5,
    },
    {
      event: 'SessionStart',
      matcher: 'compact',
      script: 'scripts/checklist/hook.py',
      mode: 'compact',
      timeout: 5,
    },
  ];

  it('agentPluginHooks_CommandsNameExistingScripts', () => {
    const file = readJson<HooksFile>('hooks/hooks.json');
    const shipped = Object.entries(file.hooks).flatMap(([event, entries]) =>
      entries.flatMap((entry) =>
        entry.hooks.map((hook) => ({
          event,
          matcher: entry.matcher,
          command: hook.command,
          timeout: hook.timeout,
        })),
      ),
    );
    const expected = HOOK_ROWS.map((row) => ({
      event: row.event,
      matcher: row.matcher,
      command: `python3 "\${CLAUDE_PLUGIN_ROOT}/${row.script}"${row.mode ? ` ${row.mode}` : ''} || true`,
      timeout: row.timeout,
    }));

    expect(shipped).toEqual(expect.arrayContaining(expected));
    expect(shipped).toHaveLength(expected.length);
    for (const row of HOOK_ROWS) {
      expect(
        existsSync(path.join(AGENT_PLUGIN_FOLDER, row.script)),
        row.script,
      ).toBe(true);
    }
  });
});

// Breaks if manager.md, look-critic.md or a manager-reference file names a file missing from the rules folder or the
// scripts folder beside it, which a manager, told the folder the rules were read from, would hit as a dead path, or if
// manager.md gives a manager-reference file no trigger to read it.
describe('pinned rules', () => {
  const rules = path.join(AGENT_PLUGIN_FOLDER, 'rules');
  const references = readdirSync(
    path.join(rules, 'manager-reference'),
  ).toSorted();
  const read = (file: string) => readFileSync(path.join(rules, file), 'utf8');

  it('pinnedRules_EveryNamedFileExists', () => {
    const named = [
      { file: 'look-critic.md', mention: 'look-critic.md' },
      {
        file: path.join('..', 'scripts', 'look-critic', 'record.py'),
        mention: 'record.py',
      },
    ];
    const texts = [
      'manager.md',
      'look-critic.md',
      ...references.map((file) => path.join('manager-reference', file)),
    ].map(read);

    expect({
      mentioned: named
        .filter(({ mention }) => texts.some((text) => text.includes(mention)))
        .map(({ file }) => file),
      missing: named
        .filter(({ file }) => !existsSync(path.join(rules, file)))
        .map(({ file }) => file),
    }).toEqual({ mentioned: named.map(({ file }) => file), missing: [] });
  });

  it('pinnedRules_CoreNamesEveryReferenceFile', () => {
    const triggered = [
      ...read('manager.md').matchAll(/manager-reference\/([a-z-]+\.md)/g),
    ].map((match) => match[1]);

    expect([...new Set(triggered)].toSorted()).toEqual(references);
  });
});
