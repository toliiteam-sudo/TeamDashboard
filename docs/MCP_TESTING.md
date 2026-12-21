# TOLII Custom MCP Server — Testing & Verification Guide

## 1. Automated Test Commands

Always run with local MariaDB/MySQL running and root `.env` configured:

```powershell
# 1. Verify database migrations
npm run db:migrate:status --prefix backend

# 2. Run dedicated MCP integration suite
node --test backend/tests/mcp.test.js

# 3. Run full backend test suite (serial execution avoids cross-file admin fixture contention)
node --test --test-concurrency=1 backend/tests/*.test.js

# 4. Run frontend unit tests & production Vite build
npm test --prefix frontend
npm run build --prefix frontend
```

---

## 2. Automated Test Coverage (`backend/tests/mcp.test.js`)

The automated suite spins up the real Express app (`backend/src/app.js`) against real MariaDB tables and verifies:

- **Auth & Token Hardening:** Missing header (`401`), invalid token (`401`), revoked token (`401`), expired token (`401`), browser JWT rejected on `/mcp` (`401`).
- **Streamable HTTP Discovery:** `initialize` + `tools/list` return all **30** TOLII MCP tools.
- **Credential Scopes & Allowlists:** `read`-only token blocked on writes (`403`); project-allowlisted token blocked from other projects (`403`).
- **RBAC Preservation:** Non-member outsider blocked (`403`), `Viewer` blocked on mutations (`403`), unassigned Developer blocked on `IN PROGRESS` (`403`), assigned Developer allowed `TODO -> IN PROGRESS -> DONE`, Developer blocked on `VERIFIED` (`403`), QA Tester allowed `DONE -> VERIFIED`.
- **Archived Project Protection:** `create_ticket` in an Archived project returns `409 Conflict`.
- **Idempotency:** Duplicate `create_ticket` call with matching `idempotencyKey` replays cached response without inserting a second row.
- **Story/Subtask Hierarchy & Links:** `Epic -> Story -> Subtask` creation, `get_ticket_hierarchy`, `link_tickets`, `unlink_tickets` (`confirm: true` guard).
- **Comments & Notifications:** `add_comment` with `@mention` creates MySQL `TicketComment` and `Notification` rows.
- **Delete Guard & Token Rotation:** `delete_ticket` requires `confirm: true` + `delete` scope + Admin role; rotating token immediately invalidates old secret.
- **Audit Logs:** `mcp_audit_logs` records successful, denied, and failed calls.

---

## 3. Manual Smoke Test via HTTP (`curl.exe` / PowerShell)

### Unauthenticated Check (Expected `401`)

```powershell
curl.exe -i -X POST http://127.0.0.1:5000/mcp `
  -H "Content-Type: application/json" `
  -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\"}"
```

### Authenticated `tools/list` Check (Expected `200`)

```powershell
curl.exe -X POST http://127.0.0.1:5000/mcp `
  -H "Authorization: Bearer YOUR_MCP_TOKEN" `
  -H "Content-Type: application/json" `
  -H "Accept: application/json, text/event-stream" `
  -d "{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/list\"}"
```

---

## 4. Real Client Verification Notes

- Automated HTTP tests verify Streamable HTTP JSON-RPC (`initialize`, `tools/list`, `tools/call`) directly against Express.
- Live **Google Antigravity**, **OpenCode CLI**, and **OpenCode Mobile** interactive tests require connecting an actual client session with a provisioned token against the live HTTPS endpoint (`https://dashboard-api.tolii.in/mcp`) after Hostinger deployment.
