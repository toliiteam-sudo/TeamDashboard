import test from 'node:test';
import assert from 'node:assert/strict';
import { isProjectScopedPath } from '../src/utils/projectSelection.js';
import {
  slugifyFilenamePart,
  buildAntigravityConfigJson,
  buildOpencodeConfigJson,
  buildMcpSetupMarkdown,
} from '../src/utils/mcpSetupGenerator.js';

test('isProjectScopedPath treats /mcp-credentials as global admin endpoint', () => {
  assert.equal(isProjectScopedPath('/mcp-credentials'), false);
  assert.equal(isProjectScopedPath('/mcp-credentials/5/rotate'), false);
});

test('mcpSetupGenerator builds valid Antigravity and OpenCode configs and markdown setup kit', () => {
  assert.equal(slugifyFilenamePart('Hetal Patel!'), 'hetal-patel');

  const rawToken = 'tolii_mcp_example_token_123456';
  const mcpUrl = 'https://dashboard-api.tolii.in/mcp';

  const agParsed = JSON.parse(buildAntigravityConfigJson({ rawToken, mcpUrl }));
  assert.equal(agParsed.mcpServers.tolii.url, mcpUrl);
  assert.equal(agParsed.mcpServers.tolii.headers.Authorization, `Bearer ${rawToken}`);

  const ocParsed = JSON.parse(buildOpencodeConfigJson({ rawToken, mcpUrl }));
  assert.equal(ocParsed.mcp.servers.tolii.type, 'remote');
  assert.equal(ocParsed.mcp.servers.tolii.oauth, false);
  assert.equal(ocParsed.mcp.servers.tolii.url, mcpUrl);
  assert.equal(ocParsed.mcp.servers.tolii.headers.Authorization, `Bearer ${rawToken}`);

  const md = buildMcpSetupMarkdown({
    credential: {
      id: 7,
      name: 'Hetal Antigravity',
      clientType: 'antigravity',
      scopes: ['read', 'write'],
      allowedProjects: [{ id: 1, projectKey: 'TOLII', name: 'TOLII App' }],
      expiresAt: '2027-03-01T00:00:00.000Z',
      user: { name: 'Hetal', email: 'hetal@tolii.in', role: 'Developer' },
    },
    rawToken,
    mcpUrl,
    dashboardUrl: 'https://dashboard.tolii.in',
  });

  assert.match(md, /TOLII MCP Connection Kit/);
  assert.match(md, /Hetal/);
  assert.match(md, /hetal@tolii\.in/);
  assert.match(md, /TOLII \(TOLII App\)/);
  assert.match(md, /tolii_mcp_example_token_123456/);
  assert.match(md, /Delete this file from your Downloads folder/i);
  assert.match(md, /\.gemini\\config\\mcp_config\.json/);
  assert.match(md, /\.config\\opencode\\opencode\.json/);
});
