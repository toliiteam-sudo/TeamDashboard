# TOLII Team Dashboard — Production QA, DevOps & Infrastructure Audit Report

**Audit Date:** 2026-12-06  
**Repository:** `https://github.com/toliiteam-sudo/TeamDashboard` (branch `main` at `49348ee`)  
**Frontend URL:** `https://team-dashboard-tolii.vercel.app`  
**Backend URL:** `https://teamdashboard-ggh8.onrender.com`  
**Database Target:** TiDB Cloud (`tolii_workspace`)  
**Object Storage Target:** Supabase Storage S3 (`tolii-uploads`)

---

## A. Executive Summary

The deployed TOLII Team Dashboard architecture (**Vercel React 19/Vite 6 frontend → Render Node/Express/Sequelize backend → TiDB Cloud SQL**) is **online and communicating cleanly** at the time of audit:
- `https://teamdashboard-ggh8.onrender.com/api/health` returned `200 OK` with `{"status":"ok","service":"tolii-workspace-api","database":"mysql"}` across repeated and concurrent requests.
- `https://team-dashboard-tolii.vercel.app` serves all SPA routes (`200 OK`) and its live compiled JS bundle (`/assets/index-Ldr1SPct.js`) targets `https://teamdashboard-ggh8.onrender.com/api`.
- CORS preflight (`OPTIONS`) and `POST /api/auth/login` from `https://team-dashboard-tolii.vercel.app` now succeed with `Access-Control-Allow-Origin: https://team-dashboard-tolii.vercel.app`.

However, **four key audit areas remain `BLOCKED`** from this local execution environment (direct TiDB Cloud inspection, live Supabase S3 `tolii-uploads` read/write/delete verification, live Chrome DevTools browser runtime inspection, and authenticated production E2E flow), and **four `FAIL` findings** affect production reliability and security (Vercel preview CORS rejection, cold-start/502 `"Failed to fetch"` UX, missing login rate limiting / overly permissive delete & release endpoints, and missing Vercel security headers + 7 moderate backend dependency advisories).

**Overall Verdict:** **CONDITIONALLY READY** *(requires live authenticated + Supabase S3 verification and recommended security/reliability hardening before full sign-off)*.

---

## B. Infrastructure Status

| Component | Target | Observed Status | Evidence Summary |
| :--- | :--- | :--- | :--- |
| **Vercel (Frontend)** | `https://team-dashboard-tolii.vercel.app` | **OPERATIONAL** | `200 OK` on `/`, `/login`, `/kanban`, `/tickets/TOLII-001`, `/releases`, `/settings`; JS (`392,673 B`) & CSS (`50,085 B`) served; `VITE_API_BASE_URL` compiled in; Chrome DevTools visual audit `BLOCKED`. |
| **Render (Backend)** | `https://teamdashboard-ggh8.onrender.com` | **OPERATIONAL (Free Tier)** | `200 OK` on `/api/health` (`481–1825 ms`); CORS allows exact Vercel prod origin; blocks Vercel preview origins (`403`); cold-start sleep applies on Free plan. |
| **TiDB Cloud (SQL)** | `tolii_workspace` | **CONNECTED VIA RENDER / DIRECT CHECK BLOCKED** | Render `/api/health` confirms active `mysql` connection; direct CLI/Sequelize inspection of TiDB Cloud `BLOCKED` (credentials not present in local `.env`); local `tolii_workspace` replica schema passed 100%. |
| **Supabase Storage (S3)** | Bucket `tolii-uploads` | **CODE READY / LIVE TEST BLOCKED** | Backend S3 client (`@aws-sdk/client-s3`) & path-style proxy verified in code; live `tolii-uploads` upload/head/download/delete `BLOCKED` (S3 credentials absent in local env). |
| **GitHub Repository** | `toliiteam-sudo/TeamDashboard` | **CLEAN & SYNCED** | `main` (`49348ee`) and `dev` (`b780087` merged into `main`) have zero file differences; `frontend/vercel.json` present on both; zero hardcoded secrets found. |

---

## C. Test Results

**Totals:** `27` Tests Evaluated — **`19` PASS** | **`4` FAIL** | **`4` BLOCKED** | **`0` NOT TESTED**

| Test ID | Test Name | Expected Result | Actual Result | Status | Evidence | Severity | Root Cause (if failed/blocked) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `P1-01` | Repo structure, `package.json`, dependencies & build scripts | Valid React 19/Vite 6 frontend and Express/Sequelize backend | Verified `frontend/package.json` & `backend/package.json` | **PASS** | `vite build` output `dist/` (`97 modules`); backend dependencies match | Info | — |
| `P1-02` | Production `main` branch parity & Vercel SPA config | `main` contains `frontend/vercel.json` and latest fixes | `origin/main` (`49348ee`) matches `dev` (`b780087`) | **PASS** | `git diff --stat origin/main..dev` empty; `frontend/vercel.json` present | Info | — |
| `P1-03` | Expected environment variable names audit | All DB, S3, JWT, CORS, and Vite env names documented & valid | Verified all expected keys in `sequelize.js`, `objectStorage.js`, `app.js`, `auth.js`, `api.js` | **PASS** | Masked local `backend/.env` check + code inspection | Info | — |
| `P1-04` | Hardcoded secret scan in tracked repository files | Zero exposed passwords, keys, tokens, or cloud endpoints | Zero matches across tracked non-doc/non-lock files | **PASS** | `git ls-files` regex scan returned 0 matches | Info | — |
| `P2-01` | Direct TiDB Cloud connection, SSL & schema inspection | Connect directly to TiDB Cloud over TLS port `4000` | Cannot connect directly from local PC | **BLOCKED** | Local `backend/.env` has `DB_HOST=127.0.0.1`, `DB_SSL=false` | High | TiDB Cloud credentials exist only on Render, not in local env |
| `P2-02` | Live TiDB Cloud connectivity via Render `/api/health` | `200 OK` with `database: "mysql"` | Returned `200 OK` (`{"status":"ok","service":"tolii-workspace-api","database":"mysql"}`) | **PASS** | 3 sequential + 5 concurrent requests to Render `/api/health` | Info | — |
| `P2-03` | SQL schema, FKs, indexes, orphans, migrations & tx rollback | 12 app tables + `sequelizemeta`, 0 missing cols, 0 orphans, rollback works | 13 tables, 12 migrations, 14 FKs, 47 indexes, 0 orphans, `txRollbackVerified: true` | **PASS** | Executed `audit_db.js` against local SQL replica of `tolii_workspace` | Info | — |
| `P3-01` | Backend S3 upload/download/proxy code audit | Multer `memoryStorage` + `PutObject`/`GetObject`/`DeleteObject` + path-style | Verified in `upload.js`, `objectStorage.js`, `attachmentController.js` | **PASS** | Code inspection of S3 client & `/api/tickets/:id/attachments/:attachmentId` | Info | — |
| `P3-02` | Live Supabase S3 (`tolii-uploads`) upload/head/get/delete test | Upload temp file, verify private access, download, match bytes, delete | Cannot execute against live Supabase bucket | **BLOCKED** | Local `STORAGE_PROVIDER=local` and `S3_*` env vars empty | High | Supabase S3 credentials exist only on Render, not in local env |
| `P4-01` | Render live `/api/health` availability | `200 OK` JSON health payload | `200 OK` (`1825 ms`, `1020 ms`, `481 ms`) | **PASS** | Direct HTTPS `GET` probes to Render | Info | — |
| `P4-02` | Render CORS preflight (`OPTIONS`) for Vercel production origin | `204` with `Access-Control-Allow-Origin: https://team-dashboard-tolii.vercel.app` | `204` returned for both `/api/auth/login` and `/api/dashboard` (incl. `authorization,content-type`) | **PASS** | `OPTIONS` headers inspection (`allow-credentials: true`, `allow-methods: GET,HEAD,PUT,PATCH,POST,DELETE`) | Info | — |
| `P4-03` | Render CORS handling for unauthorized & Vercel preview origins | Unauthorized blocked (`403`); preview deploys evaluated | Unauthorized blocked (`403`); Vercel preview origin (`*-toliis-projects.vercel.app`) also blocked (`403`) | **FAIL** | `OPTIONS` with preview origin returned `403 {"message":"Not allowed by CORS"}` without `ACAO` | Medium | `app.js` only allows exact `CLIENT_URL` strings; no wildcard/preview pattern |
| `P4-04` | Render login validation & invalid credential response | `400` on empty body; `401` on invalid credentials with CORS headers | `400 {"message":"Email and password are required."}`; `401 {"message":"Invalid email or password."}` | **PASS** | `POST /api/auth/login` with `Origin: https://team-dashboard-tolii.vercel.app` | Info | — |
| `P4-05` | Render unauthenticated route & media protection | `401` on all protected API & `/uploads/*` routes | All 7 protected routes (`/api/auth/me`, `/tickets`, `/dashboard`, `/users`, `/releases`, `/settings`, `/uploads/*`) returned `401` | **PASS** | Unauthenticated `GET` probes to Render | Info | — |
| `P4-06` | Render unknown API route handling | `404` JSON error | `404 {"message":"API route not found."}` | **PASS** | `GET /api/not-found-route` | Info | — |
| `P5-01` | Vercel public HTTPS access & asset loading | `200 OK` on `/` and static JS/CSS assets, HSTS present | `/` (`200`, `222 ms`), JS (`200`, `392,673 B`), CSS (`200`, `50,085 B`), HSTS `max-age=63072000` | **PASS** | Direct HTTPS `GET` to Vercel | Info | — |
| `P5-02` | Vercel compiled JS bundle `VITE_API_BASE_URL` check | Compiled bundle points to `https://teamdashboard-ggh8.onrender.com` | Verified `sg="https://teamdashboard-ggh8.onrender.com"`, `ug="${sg}/api"` | **PASS** | Extracted & inspected `/assets/index-Ldr1SPct.js` | Info | — |
| `P5-03` | Vercel SPA fallback on direct route navigation | `200 OK` HTML containing `<div id="root">` for all client routes | `/login`, `/kanban`, `/tickets/TOLII-001`, `/releases`, `/settings` all returned `200 OK` (`49–68 ms`) | **PASS** | Direct HTTPS `GET` probes per route | Info | — |
| `P5-04` | Live Chrome browser console, network, UI & mobile viewport check | Zero console errors, zero 404s, clean 390px/1280px layout | Unable to run Chrome DevTools browser automation | **BLOCKED** | `chrome_devtools` MCP server unavailable in environment | Medium | Browser automation MCP server not connected |
| `P6-01` | Live production E2E (`Browser -> Vercel -> Render -> TiDB -> S3`) | Full authenticated login, CRUD, attachments, logout E2E | Cannot execute authenticated live production E2E | **BLOCKED** | No production test credentials available & browser MCP unavailable | High | Per rules, existing user passwords cannot be guessed/changed |
| `P7-01` | SQL injection resilience on login | Parameterized query returns `401`, no SQL error | `POST /api/auth/login` with `' OR '1'='1` returned `401 {"message":"Invalid email or password."}` | **PASS** | Live probe on Render (`1441 ms`) | Info | — |
| `P7-02` | Tampered/malformed JWT rejection | `401` invalid token | `GET /api/auth/me` with `Bearer invalid.jwt.token` returned `401 {"message":"Invalid or expired token."}` | **PASS** | Live probe on Render (`758 ms`) | Info | — |
| `P7-03` | Oversized & malformed JSON payload handling | `413` on >1 MB JSON; `400` without stack trace on bad JSON | `1.1 MB` JSON -> `413`; truncated JSON -> `400 {"message":"Unexpected end of JSON input"}` | **PASS** | Live probes on Render (`1213 ms` / `314 ms`) | Info | — |
| `P7-04` | Auth rate limiting, RBAC & profile security audit | Brute-force rate limit on login; strict RBAC on delete/releases; current password check | No login rate limiter; any authenticated user can `DELETE /api/tickets/:id` or archive/create releases; profile password update skips current password | **FAIL** | Code inspection of `authRoutes.js`, `ticketRoutes.js`, `releaseRoutes.js`, `userController.js` | Medium | Security controls not implemented in backend routes/controllers |
| `P7-05` | Security headers & dependency vulnerability audit | Full security headers on Vercel/Render; 0 known CVEs | Vercel lacks `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `CSP`; `npm audit` shows 7 moderate backend advisories (`sequelize`, `uuid`) | **FAIL** | Live Vercel headers + `npm audit --prefix backend --json` (`frontend` has 0) | Medium | Headers missing from `frontend/vercel.json`; `sequelize`/`sequelize-cli` transitive deps |
| `P8-01` | Live performance & concurrency baseline | Stable 200s under 5 concurrent reads & fast edge delivery | Render 5 concurrent `/api/health`: all `200 OK` (`429–1070 ms`, `1072 ms` total); Vercel edge `49–222 ms` | **PASS** | Concurrent `Promise.all` probe against Render + Vercel | Info | — |
| `P8-02` | Render Free cold-start & fetch failure resilience | Graceful retry/message when Render wakes or returns proxy 502/503 | `api.js` surfaces raw `TypeError: Failed to fetch` directly on `LoginPage` with no retry or cold-start notice | **FAIL** | Inspection of `frontend/src/services/api.js#L76-L87` & `LoginPage.jsx#L30` | High | `request()` in `api.js` does not catch `TypeError` or retry transient cold-start/502s |

---

## D. Database Report

* **Engine & ORM:** MySQL 8 compatible (`Sequelize 6.37.8`, `mysql2 3.26.1`), configured in `backend/src/config/sequelize.js` and `backend/src/config/sequelizeConfig.js`.
* **Expected Production Env Vars (by name only):**
  * Required: `DB_HOST`, `DB_PORT` (`4000` for TiDB), `DB_NAME` (`tolii_workspace`), `DB_USER`, `DB_PASSWORD`, `DB_SSL` (`"true"`).
  * Optional: `DB_SSL_REJECT_UNAUTHORIZED`, `DB_SSL_CA_PATH`, `DB_SSL_CA`, `DB_POOL_MAX`.
* **Live TiDB Cloud Status:** Render `/api/health` verified active SQL connection (`{"status":"ok","database":"mysql"}`). Direct TiDB Cloud schema/data inspection from local CLI was **BLOCKED** because local `backend/.env` points to `127.0.0.1:3306` (`DB_SSL=false`).
* **Local SQL Replica Verification (`tolii_workspace`):**
  * **13 Tables Present:** `users` (`3`), `tickets` (`2`), `ticket_assignees` (`3`), `ticket_comments` (`0`), `ticket_attachments` (`1`), `ticket_activity_history` (`12`), `releases` (`0`), `release_tickets` (`0`), `activities` (`12`), `notifications` (`5`), `workspace_settings` (`1`), `ticket_counters` (`1`), `sequelizemeta` (`12`).
  * **Model Parity:** All `12` Sequelize models in `backend/src/models/sql/` match table columns (`missingCols: []`).
  * **Integrity:** `14` foreign keys, `47` index entries, `0` orphaned records across `tickets`, `ticket_assignees`, `ticket_attachments`, and `notifications`.
  * **Transactions:** Verified via intentional rollback test (`txRollbackVerified: true`).

---

## E. Storage Report

* **Implementation Audited:**
  * `backend/src/middleware/upload.js`: Multer (`15 MB` per file, extension allowlist `.png,.jpg,.jpeg,.gif,.webp,.mp4,.mov,.webm,.pdf,.txt,.log,.csv,.json,.zip`). Uses `multer.memoryStorage()` when `isS3Enabled()` is true; otherwise `multer.diskStorage()` to `backend/uploads/`.
  * `backend/src/services/objectStorage.js`: Uses `@aws-sdk/client-s3` (`PutObjectCommand`, `GetObjectCommand`, `HeadObjectCommand`, `DeleteObjectCommand`) with `forcePathStyle` and `S3_KEY_PREFIX` (`uploads/`).
  * `backend/src/controllers/attachmentController.js`: JWT-protected proxy (`GET /api/tickets/:id/attachments/:attachmentId` and `GET /uploads/:filename`).
* **Expected Production Env Vars (by name only):** `STORAGE_PROVIDER` (`s3`), `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET` (`tolii-uploads`), `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE` (`true`), `S3_KEY_PREFIX` (`uploads/`).
* **Live Bucket Test (`tolii-uploads`):** **BLOCKED** — local environment has `STORAGE_PROVIDER=local` and empty `S3_*` credentials; live upload/head/download/private-access/delete could not be executed against Supabase without local S3 credentials.

---

## F. API Report

All live probes executed against `https://teamdashboard-ggh8.onrender.com`:

| Endpoint | Method | Origin / Auth | Status | Latency | Result |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `/api/health` | `GET` | None | `200` | `481–1825 ms` | `{"status":"ok","service":"tolii-workspace-api","database":"mysql"}` |
| `/api/auth/login` | `OPTIONS` | Vercel Prod Origin | `204` | `302 ms` | `ACAO: https://team-dashboard-tolii.vercel.app` |
| `/api/dashboard` | `OPTIONS` | Vercel Prod Origin + `authorization` | `204` | `473 ms` | `ACAO` + `Access-Control-Allow-Headers: authorization,content-type` |
| `/api/auth/login` | `OPTIONS` | Vercel Preview Origin | `403` | `304 ms` | `{"message":"Not allowed by CORS"}` (no `ACAO`) |
| `/api/auth/login` | `OPTIONS` | Unauthorized Origin | `403` | `283 ms` | `{"message":"Not allowed by CORS"}` |
| `/api/auth/login` | `POST` | Vercel Prod Origin (empty body) | `400` | `446 ms` | `{"message":"Email and password are required."}` + `ACAO` |
| `/api/auth/login` | `POST` | Vercel Prod Origin (invalid test creds) | `401` | `536 ms` | `{"message":"Invalid email or password."}` + `ACAO` |
| `/api/auth/me` | `GET` | No token / Invalid JWT | `401` | `300 / 758 ms` | Enforced (`Authentication required` / `Invalid or expired token`) |
| `/api/tickets`, `/dashboard`, `/users`, `/releases`, `/settings` | `GET` | No token | `401` | `274–301 ms` | Auth middleware enforced on all routes |
| `/uploads/nonexistent.png` | `GET` | No token | `401` | `288 ms` | `protectMedia` enforced |
| `/api/not-found-route` | `GET` | None | `404` | `271 ms` | `{"message":"API route not found."}` |

---

## G. Frontend Report

* **Deployment:** `https://team-dashboard-tolii.vercel.app`
* **Live Routes Tested (HTTP `GET`):** `/` (`200`, `222 ms`), `/login` (`200`, `64 ms`), `/kanban` (`200`, `49 ms`), `/tickets/TOLII-001` (`200`, `62 ms`), `/releases` (`200`, `68 ms`), `/settings` (`200`, `50 ms`) — SPA fallback via `frontend/vercel.json` works cleanly.
* **Bundle Inspection:** `/assets/index-Ldr1SPct.js` (`392,673 B`, `200 OK`) and `/assets/index-CBDJUDpp.css` (`50,085 B`, `200 OK`). Live bundle compiles `API_ORIGIN` to `"https://teamdashboard-ggh8.onrender.com"`. No secrets or private credentials found in bundle.
* **Responsiveness (CSS Audit):** Media queries present across all page stylesheets (`AllTicketsPage.css`, `CreateTicketPage.css`, `DashboardPage.css`, `KanbanBoardPage.css`, `LoginPage.css`, `MyTasksPage.css`, `NotificationsPage.css`, `SettingsPage.css`, `TeamPage.css`, `TicketDetailPage.css`).
* **Live Chrome Console / Visual Rendering:** **BLOCKED** (`chrome_devtools` MCP unavailable).

---

## H. Security Report

### Critical
* *None observed in live configuration or repository.* (Zero committed secrets; SQL queries parameterized; JWT secret enforced at boot; protected endpoints enforce `401`; private S3 proxy design avoids exposing bucket URLs.)

### High
1. **Unverified Live Private Bucket & Upload Path (`P3-02`):** Because Supabase S3 credentials could not be tested locally, private bucket ACLs and live S3 object streaming on Render remain unverified at runtime.

### Medium
1. **No Rate Limiting / Brute-Force Protection on `/api/auth/login` (`P7-04`):** `backend/src/routes/authRoutes.js` exposes `POST /api/auth/login` without `express-rate-limit` or IP/account throttling.
2. **Overly Broad Authorization on `DELETE /api/tickets/:id` and Releases (`P7-04`):** In `backend/src/routes/ticketRoutes.js` and `releaseRoutes.js`, any authenticated user (including `Tester`/`Developer`) can delete any ticket or publish/archive releases.
3. **Profile Password Update Without Current Password (`P7-04`):** `updateMyProfile` in `backend/src/controllers/userController.js` allows changing password or email using only an active JWT without re-entering the current password.
4. **Missing Security Headers on Vercel (`P7-05`):** `https://team-dashboard-tolii.vercel.app` sends HSTS, but lacks `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, and `Content-Security-Policy` headers.
5. **Backend Dependency Advisories (`P7-05`):** `npm audit --prefix backend` reports `7` moderate vulnerabilities (`sequelize` and `uuid` transitive).

### Low
1. **No `Strict-Transport-Security` Header Set Directly by Express:** Mitigated in production by Render/Cloudflare TLS, though adding explicit HSTS in production is good defense-in-depth.
2. **10 × 15 MB `multer.memoryStorage()` Spike Potential:** Concurrent multi-file uploads in S3 mode buffer in Node RAM (up to ~150 MB per request on Render Free's 512 MB RAM).

---

## I. Root Cause Analysis — `"Failed to fetch"` on Login Page

Based on live HTTP probes, bundle inspection, and code analysis:

1. **Current Live State vs. Earlier Failures:** On the current live production origin (`https://team-dashboard-tolii.vercel.app`) when Render is awake, **both `VITE_API_BASE_URL` (`https://teamdashboard-ggh8.onrender.com`) and CORS (`Access-Control-Allow-Origin: https://team-dashboard-tolii.vercel.app`) are working** (`OPTIONS` returns `204` and `POST /api/auth/login` returns `400`/`401` JSON).
2. **Why `"Failed to fetch"` Happens in the Browser:**
   - **Render Free Tier Cold Starts / Cloudflare `502`/`503` Without CORS Headers (Primary Ongoing Cause):** Render's Free plan sleeps after 15 minutes of inactivity and takes ~30–60s to boot. If a user submits login while Render is sleeping/restarting and Cloudflare/Render returns a `502`/`503`/`504` gateway timeout—or while Render previously crashed on `127.0.0.1:3306`—the gateway error response lacks `Access-Control-Allow-Origin`. In a browser, `fetch()` treats any cross-origin response without `Access-Control-Allow-Origin` or a network timeout as a network failure and throws `TypeError: Failed to fetch`.
   - **Missing Network-Error Handling in `frontend/src/services/api.js`:** `request()` (`api.js#L76-L87`) does not catch `TypeError` or retry on cold-start `502`/`503`, so `LoginPage.jsx#L30` displays `err.message` verbatim: **`"Failed to fetch"`**.
   - **Vercel Preview URLs Blocked by CORS (`P4-03`):** If the login page is opened on a Vercel preview URL (e.g. `https://team-dashboard-tolii-*.vercel.app`) instead of the exact `https://team-dashboard-tolii.vercel.app` origin, Render rejects `OPTIONS`/`POST` with `403 {"message":"Not allowed by CORS"}` without `Access-Control-Allow-Origin`, which also renders as `"Failed to fetch"` in Chrome.
   - **Historical Causes Resolved Earlier:** Earlier in deployment, Render lacked `DB_HOST` (connecting to `127.0.0.1:3306` and crashing) and `CLIENT_URL` did not match the Vercel URL.

---

## J. Recommended Fixes (Prioritized)

### 1. Critical
* *(Verify blocked live integrations)* Run an authenticated upload/download/delete test in the live UI (`https://team-dashboard-tolii.vercel.app`) once logged in to confirm Supabase S3 `tolii-uploads` works end-to-end on Render.

### 2. High
* **Cold-start / network error handling & retry (`frontend/src/services/api.js`):** Wrap `fetch()` in `request()` to detect `TypeError` / `502`/`503`/`504`, perform 1–2 short retries (or pre-warm `/api/health` on `LoginPage` mount), and throw a clear user-friendly message (`"Backend server is waking up or unreachable. Please wait 30 seconds and try again."`) instead of raw `"Failed to fetch"`.
* **Vercel Preview CORS support (`backend/src/app.js`):** Support optional `ALLOWED_ORIGIN_PATTERNS` (or allow Vercel preview subdomains for your project if desired) alongside `CLIENT_URL` so preview deployments don't fail with `Failed to fetch`.

### 3. Medium
* **Add login rate limiting (`backend/src/routes/authRoutes.js`):** Add `express-rate-limit` on `POST /api/auth/login` (e.g., max 10–15 requests per 15 min per IP).
* **Tighten RBAC (`backend/src/routes/ticketRoutes.js`, `backend/src/controllers/ticketController.js`, `backend/src/routes/releaseRoutes.js`):** Restrict `DELETE /api/tickets/:id` to `Administrator` or the ticket's `reporter`, and restrict release creation/archiving to `Administrator` (or `Administrator`/`Tester`).
* **Require current password on profile password/email change (`backend/src/controllers/userController.js`):** Verify `currentPassword` via `user.comparePassword(...)` in `updateMyProfile` before updating `passwordHash` or `email`.
* **Add security headers to Vercel (`frontend/vercel.json`):** Add `headers` rules for `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: strict-origin-when-cross-origin`.
* **Update backend dependencies (`backend/package.json`):** Review and update `sequelize` / `sequelize-cli` / `multer` when ready (`npm audit` reported 7 moderate advisories).

### 4. Low
* **Lower Multer per-request file count or cap concurrent memory usage (`backend/src/middleware/upload.js`):** Consider capping max files per request at `5` on Render Free (512 MB RAM) to prevent OOM spikes during simultaneous 15 MB uploads.

---

## K. Production Readiness Score

| Area | Score | Rationale |
| :--- | :---: | :--- |
| **Frontend** | **78 / 100** | Live Vercel HTTPS, SPA rewrites, and API URL verified; penalized for raw `Failed to fetch` UX on cold starts and `BLOCKED` live Chrome DevTools execution. |
| **Backend** | **82 / 100** | Live `/api/health`, CORS for prod origin, auth guards, input validation, and concurrency all passed; penalized for preview CORS failure and missing login rate limiting. |
| **Database** | **70 / 100** | Render `/api/health` proves TiDB Cloud connection works and local `tolii_workspace` replica passed 100% schema/FK/tx checks; capped because direct TiDB Cloud inspection was `BLOCKED`. |
| **Storage** | **40 / 100** | Code-level Supabase S3 integration is solid and proxy routes are JWT-protected, but live `tolii-uploads` upload/download/delete could not be verified (`BLOCKED`). |
| **Security** | **72 / 100** | Strong auth/JWT enforcement, parameterized queries, no exposed secrets, and private S3 proxy; penalized for missing login rate limiter, permissive delete/release RBAC, missing Vercel headers, and 7 moderate backend advisories. |
| **End-to-End Functionality** | **45 / 100** | Unauthenticated prod probes passed, but authenticated live E2E (`Browser -> Vercel -> Render -> TiDB -> S3`) is `BLOCKED` without test credentials and browser automation. |

---

## L. Final Verdict

**`CONDITIONALLY READY`**

The core production infrastructure (**Vercel + Render + TiDB Cloud**) is live, properly wired, and passing all unauthenticated health, CORS (for `https://team-dashboard-tolii.vercel.app`), SPA routing, and input/JWT validation checks. Full production sign-off requires:
1. Executing an authenticated login + ticket attachment upload/download test in the live app to confirm **Supabase S3 (`tolii-uploads`)** end-to-end.
2. Adding cold-start retry / friendly error messaging in `frontend/src/services/api.js` and rate-limiting on `POST /api/auth/login`.
