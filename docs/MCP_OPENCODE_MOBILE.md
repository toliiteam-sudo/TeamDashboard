# Connecting OpenCode Desktop, CLI & OpenCode Mobile to TOLII MCP

## 1. How OpenCode Mobile + TOLII MCP Work Together

Understand the boundary clearly:

1. **TOLII MCP Server (`https://dashboard-api.tolii.in/mcp`):**
   - Runs permanently on your **live Hostinger backend** over HTTPS using stateless Streamable HTTP.
   - Needs **no local laptop process**, **no STDIO**, and **no shared Wi-Fi** with your dashboard server.
2. **OpenCode Mobile (Android / iOS) vs. OpenCode Host (`opencode serve`):**
   - OpenCode Mobile is a mobile client interface that connects to an **OpenCode Server/Host** (your desktop, cloud VM, or always-on OpenCode server reachable via HTTPS / Tailscale / tunnel).
   - Your OpenCode Host loads `opencode.json` and calls `https://dashboard-api.tolii.in/mcp` over the internet whenever you send a natural-language prompt from your phone.
   - **You do NOT need to be on the same Wi-Fi as Hostinger**, and if your OpenCode host is exposed via a private VPN (like Tailscale) or remote server, you can create and manage TOLII tickets from cellular data anywhere.

---

## 2. Generate a Dedicated OpenCode Token

Create separate tokens for CLI/Desktop and Mobile so you can revoke a lost phone independently:

```powershell
# Desktop / CLI
npm run mcp:token --prefix backend -- create --email dev@tolii.in --name "OpenCode Desktop" --client opencode --scopes read,write

# Mobile
npm run mcp:token --prefix backend -- create --email dev@tolii.in --name "OpenCode Mobile Phone" --client opencode-mobile --scopes read,write
```

---

## 3. OpenCode `opencode.json` Remote MCP Configuration

Add `"tolii"` under `"mcp"` in your global (`~/.config/opencode/opencode.json`) or workspace (`opencode.json`) config:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "tolii": {
      "type": "remote",
      "url": "https://dashboard-api.tolii.in/mcp",
      "enabled": true,
      "headers": {
        "Authorization": "Bearer {env:TOLII_MCP_TOKEN}"
      }
    }
  }
}
```

Set `TOLII_MCP_TOKEN=tolii_mcp_...` in the environment running OpenCode (or temporarily inline the Bearer token if configuring on a trusted personal device without env var injection). Never commit `opencode.json` containing a real token to Git.

---

## 4. OpenCode CLI Verification

Run on the machine hosting OpenCode:

```bash
opencode mcp list
```

Verify `tolii` shows as connected / enabled. Test from CLI or OpenCode Mobile:

> *"Create a new feature ticket in TOLII project titled Add push notification support. Assign it to Kuldip and add a comment that initial development is planned."*

Expected execution sequence by the AI agent:
1. Calls `create_ticket` (`project: "TOLII"`, `type: "Feature"`, `title: "Add push notification support"`, `assignees: ["Kuldip"]`).
2. Receives the generated ticket code (e.g. `TOLII-105`) and `dashboardUrl`.
3. Calls `add_comment` (`ticketId: "TOLII-105"`, `text: "Initial development is planned."`).
4. Replies concisely with the created ticket ID (`TOLII-105`) and clickable link `https://dashboard.tolii.in/tickets/TOLII-105`.
