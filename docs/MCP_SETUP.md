# TOLII Custom MCP Server — Setup & Deployment Guide

## 1. Local Development Setup

### Prerequisites
- Node.js **22.x** (CommonJS backend)
- Local MariaDB / MySQL running on `127.0.0.1:3306`
- Root `.env` copied from `.env.example`

### Install Dependencies & Apply Migration

```powershell
# From repository root (d:\HVK STUDIOS\TeamDashboard)
npm install --prefix backend
npm run db:migrate --prefix backend
npm run db:migrate:status --prefix backend
```

Verify `202612210001-create-mcp-tables.js` shows status `up`.

### Root `.env` Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `MCP_ENABLED` | Optional | `true` | Enables or disables `/mcp` (`false` returns HTTP 503). |
| `MCP_TOKEN_PEPPER` | Recommended | Derived from `JWT_SECRET` | Dedicated 32+ char secret pepper for HMAC-SHA256 hashing of MCP tokens. |
| `MCP_RATE_LIMIT_PER_MIN` | Optional | `120` | Sliding-window requests per minute per credential. |
| `APP_PUBLIC_URL` | Optional | `https://dashboard.tolii.in` | Base URL used in returned `dashboardUrl` links. |

Generate a cryptographically random pepper (never commit `.env`!):

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Start Local Backend

```powershell
npm run dev --prefix backend
```

The MCP endpoint is live at `http://127.0.0.1:5000/mcp`.

---

## 2. Managing Per-User & Per-Client MCP Tokens

Each developer and AI client should have its **own credential** linked to their actual TOLII user account (`users.email`). Never share one global Administrator token across all clients.

### Create a Token

```powershell
# Google Antigravity token for a developer (scoped to TOLII project, read+write)
npm run mcp:token --prefix backend -- create --email dev@tolii.in --name "Kuldip Antigravity" --client antigravity --scopes read,write --projects TOLII --expires-days 180

# OpenCode Mobile token
npm run mcp:token --prefix backend -- create --email admin@tolii.in --name "Admin OpenCode Mobile" --client opencode-mobile --scopes read,write,delete

# Read-only monitoring token
npm run mcp:token --prefix backend -- create --email qa@tolii.in --name "QA Reporting" --client other --scopes read
```

**Important:** Copy the printed `tolii_mcp_...` Bearer token immediately — only its HMAC-SHA256 hash is stored in MySQL.

### List, Rotate, or Revoke Tokens

```powershell
npm run mcp:token --prefix backend -- list
npm run mcp:token --prefix backend -- list --email dev@tolii.in
npm run mcp:token --prefix backend -- rotate --id 3
npm run mcp:token --prefix backend -- revoke --id 3
```

---

## 3. Hostinger Production Deployment Checklist

Push to `main` deploys code, **not database schema migrations or hPanel environment variables**. Before/during release:

1. **Apply Production Migration via Hostinger phpMyAdmin** (only after user approval):
   Run the SQL from `backend/src/migrations/202612210001-create-mcp-tables.js` (`mcp_credentials`, `mcp_audit_logs`, `mcp_idempotency_keys`) and record `'202612210001-create-mcp-tables.js'` in `SequelizeMeta`.
2. **Add Optional hPanel Environment Variables** (`dashboard-api.tolii.in` → **Environment variables**):
   - `MCP_ENABLED=true`
   - `MCP_TOKEN_PEPPER=<64-char random hex>`
   - `MCP_RATE_LIMIT_PER_MIN=120`
3. **Preserve Existing Hostinger Settings:**
   - Keep `PORT` unchanged
   - Keep `SERVE_FRONTEND=false`
   - Keep `DB_*`, `JWT_SECRET`, `S3_*`, `WHATSAPP_*` untouched
4. **Verify Live Health & Auth Guard:**
   - `GET https://dashboard-api.tolii.in/api/health` → `200 OK`
   - `POST https://dashboard-api.tolii.in/mcp` without token → `401 Unauthorized` (proving `/mcp` is routed to Node.js and protected).
