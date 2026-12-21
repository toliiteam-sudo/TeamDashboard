# Connecting Google Antigravity to TOLII MCP

Google Antigravity natively supports remote Streamable HTTP MCP servers with Bearer authentication.

## 1. Create Your Antigravity MCP Token

Run this on the backend server (or locally against the target DB):

```powershell
npm run mcp:token --prefix backend -- create `
  --email your-email@tolii.in `
  --name "Antigravity Laptop" `
  --client antigravity `
  --scopes read,write `
  --projects TOLII
```

Copy the generated `tolii_mcp_...` token.

## 2. Configure Antigravity (`mcp_config.json`)

In Antigravity:
1. Open the Agent sidebar menu (`...`) → **MCP Servers** → **Manage MCP Servers** → **View raw config** (or open `C:\Users\<YourUser>\.gemini\antigravity\mcp_config.json` on Windows / `~/.gemini/antigravity/mcp_config.json` on macOS/Linux).
2. Add the `"tolii"` server entry:

```json
{
  "mcpServers": {
    "tolii": {
      "serverUrl": "https://dashboard-api.tolii.in/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_TOLII_MCP_TOKEN"
      }
    }
  }
}
```

For local testing against `http://127.0.0.1:5000`:

```json
{
  "mcpServers": {
    "tolii-local": {
      "serverUrl": "http://127.0.0.1:5000/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_LOCAL_MCP_TOKEN"
      }
    }
  }
}
```

3. Save the file and click **Refresh** in Antigravity's **Manage MCP Servers** panel. All 30 TOLII tools will appear under `tolii`.

## 3. Example Natural-Language Prompts

- *"List my open tasks in TOLII."*
- *"Create a high priority bug in TOLII project, assign it to Hetal and move it to IN PROGRESS."*
  - Note: Moving a ticket to `IN PROGRESS` requires the acting MCP user to be assigned to the ticket (or Hetal moving it with her own token), matching TOLII's strict assignee transition rules.
- *"Show dashboard stats and recent activity for TOLII."*
