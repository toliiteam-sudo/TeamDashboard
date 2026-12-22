export function slugifyFilenamePart(value, fallback = 'member') {
  const cleaned = String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return cleaned || fallback;
}

export function buildAntigravityConfigJson({ rawToken, mcpUrl = 'https://dashboard-api.tolii.in/mcp' }) {
  return JSON.stringify(
    {
      mcpServers: {
        tolii: {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${rawToken}`,
          },
        },
      },
    },
    null,
    2
  );
}

export function buildOpencodeConfigJson({ rawToken, mcpUrl = 'https://dashboard-api.tolii.in/mcp' }) {
  return JSON.stringify(
    {
      $schema: 'https://opencode.ai/config.json',
      mcp: {
        servers: {
          tolii: {
            type: 'remote',
            url: mcpUrl,
            oauth: false,
            headers: {
              Authorization: `Bearer ${rawToken}`,
            },
          },
        },
      },
    },
    null,
    2
  );
}

export function buildMcpSetupMarkdown({
  credential,
  rawToken,
  mcpUrl = 'https://dashboard-api.tolii.in/mcp',
  dashboardUrl = 'https://dashboard.tolii.in',
}) {
  const memberName = credential?.user?.name || 'Team Member';
  const memberEmail = credential?.user?.email || '';
  const memberRole = credential?.user?.role || 'Member';
  const scopes = Array.isArray(credential?.scopes) ? credential.scopes.join(', ') : 'read, write';
  const projectLabel =
    Array.isArray(credential?.allowedProjects) && credential.allowedProjects.length > 0
      ? credential.allowedProjects.map((p) => `${p.projectKey} (${p.name})`).join(', ')
      : 'All authorized TOLII projects';
  const expiresLabel = credential?.expiresAt
    ? new Date(credential.expiresAt).toISOString().slice(0, 10)
    : 'Never (until revoked)';

  const antigravityJson = buildAntigravityConfigJson({ rawToken, mcpUrl });
  const opencodeJson = buildOpencodeConfigJson({ rawToken, mcpUrl });

  return `# TOLII MCP Connection Kit — ${memberName}

> **Security Warning — Private Credential File**  
> This file contains a personal TOLII MCP Bearer token issued for **${memberName}** (${memberEmail}).  
> 1. Never share this file in public channels or commit it to Git.  
> 2. Delete this file from your Downloads folder after setup completes.  
> 3. If lost or exposed, ask a TOLII Administrator to revoke/rotate credential \`#${credential?.id || ''}\` immediately.

---

## Credential Details

| Field | Value |
| --- | --- |
| **Credential Label** | ${credential?.name || 'TOLII MCP'} |
| **Client Target** | ${credential?.clientType || 'antigravity'} |
| **Member Name** | ${memberName} |
| **TOLII Account Email** | ${memberEmail} |
| **Dashboard Role** | ${memberRole} |
| **Allowed Scopes** | \`${scopes}\` |
| **Allowed Projects** | ${projectLabel} |
| **Expires** | ${expiresLabel} |
| **MCP Endpoint URL** | ${mcpUrl} |
| **Live Dashboard** | ${dashboardUrl} |

---

## Instructions for AI Agent (Antigravity / OpenCode)

If the user shared this file with you and asked to connect TOLII MCP:

1. **Read existing config file first** — if the config file already exists, **merge** the \`"tolii"\` entry carefully so existing MCP servers are not overwritten.
2. **Choose the config path for the user's client:**
   - **Google Antigravity:**
     - Windows: \`%USERPROFILE%\\.gemini\\config\\mcp_config.json\`
     - macOS / Linux: \`~/.gemini/config/mcp_config.json\`
   - **OpenCode Desktop / CLI / Mobile Host:**
     - Windows: \`%USERPROFILE%\\.config\\opencode\\opencode.json\`
     - macOS / Linux: \`~/.config/opencode/opencode.json\`
3. **Never write the token inside any project Git repository.** Write only to the user's personal global config path above.
4. **Verify connection** by calling the read-only \`list_projects\` tool after configuration/refresh.
5. Remind the user to delete this downloaded setup file once verified.

---

## Option A — Google Antigravity Config (\`mcp_config.json\`)

Path:
- Windows: \`%USERPROFILE%\\.gemini\\config\\mcp_config.json\`
- macOS/Linux: \`~/.gemini/config/mcp_config.json\`

\`\`\`json
${antigravityJson}
\`\`\`

After saving, click **Refresh** in Antigravity (**... → MCP Servers**) or restart Antigravity.

---

## Option B — OpenCode Desktop / CLI / Mobile Config (\`opencode.json\`)

Path:
- Windows: \`%USERPROFILE%\\.config\\opencode\\opencode.json\`
- macOS/Linux: \`~/.config/opencode/opencode.json\`

\`\`\`json
${opencodeJson}
\`\`\`

After saving, restart OpenCode Desktop (or run \`opencode mcp list\` in CLI). OpenCode Mobile connected to your OpenCode host will automatically inherit \`tolii\`.

---

## Quick Test Prompt After Connecting

\`\`\`text
List my TOLII projects and show current dashboard stats.
\`\`\`
`;
}

export function triggerTextDownload(filename, content, mimeType = 'text/plain;charset=utf-8') {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
