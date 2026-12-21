# TOLII Custom MCP Server — Architecture

## Overview

The TOLII Custom MCP Server extends the existing **TOLII Team Dashboard** Node.js + Express backend with a remote **Model Context Protocol (MCP)** endpoint at:

- **Production:** `https://dashboard-api.tolii.in/mcp`
- **Local Development:** `http://127.0.0.1:5000/mcp`

It runs inside the **same Express 4 process**, shares the **same Hostinger MySQL / local MariaDB connection pool**, and invokes the **same Sequelize models, authorization middlewares, and controllers** as the React web dashboard.

```text
AI Clients (Antigravity / OpenCode Desktop / OpenCode CLI / OpenCode Host + Mobile)
        │  HTTPS + Authorization: Bearer tolii_mcp_...
        ▼
Hostinger Node.js Express App (backend/src/app.js)
        │
        ├─► /mcp  ──► mcpAuth.js (HMAC-SHA256 Bearer verify, rate limit, scope, project allowlist)
        │               │
        │               ▼
        │          StreamableHTTPServerTransport (stateless, JSON response mode)
        │               │
        │               ▼
        │          toliiMcpServer.js (30 Zod-validated MCP tools)
        │               │
        │               ▼
        │          controllerBridge.js (idempotency check + audit log + Express chain runner)
        │               │
        │               ▼
        │          Existing Middlewares & Controllers
        │            ├─ projectContext.js (membership, role capabilities, Archived 409)
        │            ├─ ticketController.js (TicketCounter, hierarchy depth, links)
        │            ├─ projectController.js
        │            ├─ dashboardController.js
        │            ├─ userController.js
        │            └─ notificationHelper.js + whatsappEventService.js
        ▼
Existing MySQL / MariaDB Database + Sequelize Models
  ├─ Existing tables: users, projects, project_members, tickets, ticket_assignees, ...
  └─ MCP tables: mcp_credentials, mcp_audit_logs, mcp_idempotency_keys
```

## Key Architectural Decisions

1. **Single Process & Zero Extra Infrastructure**
   - Uses `@modelcontextprotocol/sdk` (`^1.32.3`) with `StreamableHTTPServerTransport` inside `backend/src/routes/mcpRoutes.js`.
   - No second backend, no separate database, no Redis, and no paid external MCP hosting.

2. **Stateless Streamable HTTP (`enableJsonResponse: true`)**
   - Configured with `{ sessionIdGenerator: undefined, enableJsonResponse: true }`.
   - Every `POST /mcp` call initializes a short-lived `McpServer` + `StreamableHTTPServerTransport` bound to the authenticated `req.mcpContext`, handles the JSON-RPC call, and closes cleanly when the response ends.
   - Stateless JSON responses avoid long-lived SSE buffering issues behind Hostinger's HTTP proxy and survive process restarts without broken in-memory session IDs.

3. **Zero Duplicated Business Logic (`controllerBridge.js`)**
   - Instead of reimplementing SQL queries or permission checks inside MCP tool handlers, `runControllerChain(...)` executes the existing Express middleware and controller functions (`requireProjectAccess`, `requireTicketWriteAccess`, `createTicket`, `updateTicket`, `updateTicketStatus`, `addComment`, `deleteTicket`, `addTicketLink`, `removeTicketLink`, `getDashboardData`, `getTeamOverview`, etc.).
   - Every MCP mutation preserves `TicketCounter` ID generation, `TicketActivityHistory`, `Activity`, `Notification` (`@mentions`), and `whatsappEventService` Baileys alerts.

4. **Database Schema Additions (`202612210001-create-mcp-tables.js`)**
   - `mcp_credentials`: Per-user, per-client token metadata (`token_prefix`, keyed HMAC-SHA256 `token_hash`, `scopes_json`, `allowed_project_ids_json`, `expires_at`, `revoked_at`, `last_used_at`).
   - `mcp_audit_logs`: Tool execution and authentication audit trail (`credential_id`, `user_id`, `project_id`, `tool_name`, `action_type`, `target_ref`, `status`, `error_message`, `duration_ms`).
   - `mcp_idempotency_keys`: Stores cached responses keyed by `(credential_id, tool_name, idempotency_key)` so client retries never create duplicate tickets or comments.

## Core Source Files

| Component | Path |
| --- | --- |
| Express mount | `backend/src/app.js` |
| MCP HTTP router | `backend/src/routes/mcpRoutes.js` |
| Bearer authentication & scopes | `backend/src/middleware/mcpAuth.js` |
| Controller bridge & idempotency | `backend/src/mcp/controllerBridge.js` |
| 30 Zod tool definitions | `backend/src/mcp/toliiMcpServer.js` |
| CLI credential manager | `backend/src/scripts/manageMcpTokens.js` |
| Sequelize migration | `backend/src/migrations/202612210001-create-mcp-tables.js` |
| Sequelize models | `backend/src/models/sql/McpCredential.js`, `McpAuditLog.js`, `McpIdempotencyKey.js` |
| Integration test suite | `backend/tests/mcp.test.js` |
