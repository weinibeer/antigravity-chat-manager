import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createTreeService, treeTools } from './tree-service.mjs';

const resource = 'ui://antigravity-chat-manager/index.html';
const visibility = { ui: { visibility: ['app'] } };
const server = new McpServer({ name: 'antigravity-chat-manager', version: '1.2.0' });
const appCapable = () => Boolean(server.server.getClientCapabilities()?.extensions?.['io.modelcontextprotocol/ui']);
const notice = (text) => ({ content: [{ type: 'text', text }] });
const call = createTreeService({ home: homedir(), dataPath: process.env.PLUGIN_DATA });

server.registerResource('antigravity-chat-manager', resource, { mimeType: 'text/html;profile=mcp-app' }, async () => ({
  contents: [{ uri: resource, mimeType: 'text/html;profile=mcp-app',
    text: readFileSync(join(__dirname, 'index.html'), 'utf8'), _meta: { ui: { csp: {} } } }],
}));
server.registerTool('open_tree_project', {
  title: 'Antigravity Chat Manager', description: 'Open Antigravity Chat Manager.', _meta: {
    ui: { resourceUri: resource, visibility: ['app'] },
    'com.google.antigravity/ui': { entrypoints: [{ type: 'global', title: 'Antigravity Chat Manager' }] },
  }, annotations: { readOnlyHint: true },
}, () => notice('Antigravity Chat Manager is available in the desktop view.'));
for (const [name, { title, schema, readOnlyHint }] of treeTools) {
  server.registerTool(name, { title, inputSchema: schema, _meta: visibility,
    annotations: { readOnlyHint, destructiveHint: false, openWorldHint: false } }, async (args, extra) => {
    const result = appCapable() ? await call(name, args, extra._meta?.['antigravity.google/root_conversation_id']) :
      { isError: true, structuredContent: { code: 'desktop_required' } };
    return { ...notice(result.isError ? 'Antigravity Chat Manager could not perform this operation.' :
      'Antigravity Chat Manager handled a local operation.'), ...result };
  });
}
server.connect(new StdioServerTransport()).catch(() => { process.exitCode = 1; });
