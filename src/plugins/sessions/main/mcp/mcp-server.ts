import type { Readable, Writable } from 'node:stream';
import { Server } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import type { Disposable } from '../../../../contracts/disposable';
import type { PluginLog } from '../../../../contracts/log';
import { errorText } from '../../../../shared/error-text';
import {
  type AgentSession,
  type ConnectedSession,
  errorResult,
  type ToolDefinition,
  type ToolPreloadSource,
  type ToolResult,
  type ToolSession,
} from '../../contract';

const SERVER_VERSION = '1.0.0';

// The tool list a connection serves, read on each `tools/list`.
export interface LiveTools {
  tools(): ToolDefinition[];
  onToolsChanged(listener: () => void): Disposable;
}

// What a connection's server says its name is, and how it reads the calling
// tool-use id from a call's raw `_meta`, null when the call carries none.
// `preloadToolMeta` is the `_meta` the session's harness loads a tool up front
// for, null when its harness has none; it and `preloadSources` are read at
// each `tools/list`.
export interface McpServeOptions {
  serverName: string;
  toolUseIdOf(meta: Readonly<Record<string, unknown>> | null): string | null;
  preloadToolMeta(): Readonly<Record<string, unknown>> | null;
  preloadSources(): Iterable<ToolPreloadSource>;
  log: PluginLog;
}

// Every name the sources give `session`; a source that throws is logged and
// gives none.
function preloadedNames(
  session: AgentSession,
  sources: Iterable<ToolPreloadSource>,
  log: PluginLog,
): Set<string> {
  const names = new Set<string>();
  for (const source of sources) {
    try {
      for (const name of source(session)) {
        names.add(name);
      }
    } catch (error) {
      log(`tool preload for session ${session.id} failed: ${errorText(error)}`);
    }
  }
  return names;
}

// The live tools as `tools/list` answers them for `session`: each one a source
// names carries the harness's preload mark as `_meta`, and a named tool the
// list lacks is logged once per name in `loggedUnknown`, since a role may name
// a tool that exists only while a workflow contributes it.
function listedTools(
  tools: readonly ToolDefinition[],
  session: AgentSession,
  options: McpServeOptions,
  loggedUnknown: Set<string>,
) {
  const preloadMeta = options.preloadToolMeta();
  const preloaded =
    preloadMeta === null
      ? new Set<string>()
      : preloadedNames(session, options.preloadSources(), options.log);
  const listedNames = new Set(tools.map((tool) => tool.name));
  const unknownNames = [...preloaded].filter(
    (name) => !listedNames.has(name) && !loggedUnknown.has(name),
  );
  unknownNames.forEach((name) => loggedUnknown.add(name));
  if (unknownNames.length > 0) {
    options.log(
      `tool preload for session ${session.id} names no listed tool: ${unknownNames.join(', ')}`,
    );
  }
  // MCP's tool type requires the literal `type: 'object'` on every schema.
  return tools.map((tool) => ({
    ...tool,
    inputSchema: { ...tool.inputSchema, type: 'object' as const },
    ...(preloadMeta !== null && preloaded.has(tool.name)
      ? { _meta: { ...preloadMeta } }
      : {}),
  }));
}

// A thrown Error becomes an error result naming its type.
async function callTool(
  session: ToolSession,
  name: string,
  args: unknown,
  meta: Readonly<Record<string, unknown>> | null,
  options: McpServeOptions,
  signal: AbortSignal,
): Promise<ToolResult> {
  try {
    return await session.call(name, args, {
      toolUseId: options.toolUseIdOf(meta),
      signal,
    });
  } catch (error) {
    if (error instanceof Error) {
      return errorResult(`${error.name}: ${error.message}`);
    }
    throw error;
  }
}

// One MCP server for one connection, named `options.serverName`, listing the
// live `tools`, each tool the preload sources name for `session.session`
// marked with `options.preloadToolMeta()`, telling the client when they
// change, and sending every call to `session`, which rejects an unknown name,
// with the tool-use id `options.toolUseIdOf` reads from the call's `_meta`;
// `input` may arrive paused, holding bytes sent before the server existed.
export function serveMcp(
  streams: { input: Readable; output: Writable },
  session: ConnectedSession,
  tools: LiveTools,
  options: McpServeOptions,
): { close(): Promise<void> } {
  const server = new Server(
    { name: options.serverName, version: SERVER_VERSION },
    { capabilities: { tools: { listChanged: true } } },
  );
  const loggedUnknown = new Set<string>();
  server.setRequestHandler('tools/list', async () => ({
    tools: listedTools(tools.tools(), session.session, options, loggedUnknown),
  }));
  server.setRequestHandler('tools/call', async (request, ctx) => {
    const { name, arguments: args, _meta: meta } = request.params;
    // The SDK's result type has a string index signature, which an interface lacks.
    return {
      ...(await callTool(
        session,
        name,
        args,
        meta ?? null,
        options,
        ctx.mcpReq.signal,
      )),
    };
  });
  const connected = server
    .connect(new StdioServerTransport(streams.input, streams.output))
    .then(() => {
      streams.input.resume();
    });
  // A notice that rejects found the connection closing.
  const toolsChanged = tools.onToolsChanged(() => {
    connected.then(() => server.sendToolListChanged()).catch(() => undefined);
  });
  return {
    close: async () => {
      toolsChanged.dispose();
      await connected;
      await server.close();
    },
  };
}
