# TOLII Custom MCP Server — Security Model

## 1. Dedicated Credential Architecture

- **No Shared Browser JWTs:** Browser `localStorage` JWTs signed for the React SPA are rejected (`401`) on `/mcp`.
- **Hashed Storage Only:** Raw tokens (`tolii_mcp_<32-byte-base64url>`) are shown **once** at creation/rotation time and discarded. MySQL `mcp_credentials` stores only an 18-char `token_prefix` and a keyed HMAC-SHA256 `token_hash` (with constant-time digest comparison).
- **Per-User Attribution:** Every credential binds to a real active `User` (`user_id`). Activity timelines, notifications, comment authorship, and WhatsApp alerts reflect the exact developer/admin owning that token.
- **No Frontend Exposure:** MCP tokens live solely in CLI creation output, AI client config files (`~/.gemini/antigravity/mcp_config.json`, `opencode.json`), or environment variables — never in React source or public `/api/health`.

## 2. Defense-in-Depth Authorization

Every `/mcp` tool call passes **four sequential security gates**:

1. **Authentication Gate (`mcpAuth.js`):**
   - Validates Bearer token hash, non-revoked status (`revoked_at IS NULL`), non-expired status (`expires_at IS NULL OR expires_at > NOW()`), active user (`is_active = true`), and per-credential sliding-window rate limit (`MCP_RATE_LIMIT_PER_MIN`).
2. **Credential Scope Gate (`assertMcpScope`):**
   - Tokens carry explicit scopes: `read`, `write`, `delete`.
   - Read-only tokens cannot invoke any mutation tool (`403`).
   - Standard developer tokens (`read,write`) cannot invoke `delete_ticket` or `unlink_tickets` (`403`).
3. **Credential Project Allowlist (`assertProjectAllowedByCredential`):**
   - Optional `allowed_project_ids_json` locks a token to specific project(s) (e.g., `["TOLII"]`), blocking cross-project access even if the user belongs to multiple projects.
4. **Application RBAC & Workflow Gate (`projectContext.js` + `ticketController.js`):**
   - Enforces `ProjectMember` roles (`Viewer` read-only, `Developer`, `Tester`, `Project Admin`) and global `Administrator` rules.
   - Enforces `requireActive: true` (returns `409 Conflict` for Archived projects).
   - Enforces assignee-only work transitions (`TODO -> IN PROGRESS -> DONE`) and Tester/QA-only `DONE -> VERIFIED`.

## 3. Destructive & AI-Safety Guardrails

- **No Arbitrary Execution:** Zero dynamic SQL, zero eval/shell tools. All inputs are strictly validated with **Zod** schemas before invoking controllers.
- **Explicit Confirmation:** `delete_ticket` and `unlink_tickets` reject execution (`400`) unless `confirm: true` is explicitly passed AND the token holds the `delete` scope AND the user is a Project/Global Admin.
- **Idempotency Replay Protection:** Passing `idempotencyKey` prevents duplicate ticket creation or comment spamming when mobile/desktop MCP clients retry timed-out HTTP requests.
- **Audit Logging (`mcp_audit_logs`):** Logs failed auth attempts, permission denials (`status='denied'`), errors, and successful tool calls with user ID, credential ID, project ID, target ticket code, and latency.

## 4. Extensibility for OAuth 2.1

`authenticateMcpBearer(req)` in `backend/src/middleware/mcpAuth.js` populates a normalized `req.mcpContext` (`credentialId`, `user`, `scopes`, `allowedProjectIds`). Future OAuth 2.1 / PKCE JWT introspection can be added as an additional token verifier producing the same `req.mcpContext` contract without touching any of the 30 MCP tools.
