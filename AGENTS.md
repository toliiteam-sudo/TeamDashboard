---
description: Permanent AI-managed feature development, strict all-pass quality gate, and direct-to-main Hostinger production release workflow for TOLII Team Dashboard.
---

# TOLII Team Dashboard — Antigravity Workspace Rules

Developers on this team do **not** run manual Git commands, branches, PRs, or deployments. When a developer describes a feature or bug in plain English in Antigravity, the AI assistant manages the complete lifecycle automatically—subject to the **Strict All-Pass Gate** below.

## 1. Production Architecture & Target Branch

- **GitHub Repository:** `https://github.com/toliiteam-sudo/TeamDashboard`
- **Production Branch:** `main` *(Hostinger Git auto-deploys directly from `main`; do not use `dev` as the deployment branch)*
- **Frontend:** React 19 + Vite 6 (`frontend/`) → hosted on **Hostinger** (`https://dashboard.tolii.in`, `frontend/public/.htaccess` for SPA fallback, `VITE_API_BASE_URL=https://dashboard-api.tolii.in`)
- **Backend:** Node.js + Express + Sequelize (`backend/`) → hosted on **Hostinger Node.js App** (`https://dashboard-api.tolii.in`, `SERVE_FRONTEND=false`, `CLIENT_URL=https://dashboard.tolii.in`)
- **Database:** Hostinger MySQL (`127.0.0.1:3306`)
- **File Storage:** Supabase Storage private S3-compatible bucket (`tolii-uploads`, `STORAGE_PROVIDER=s3`) or persistent disk (`STORAGE_PROVIDER=local` with `UPLOAD_DIR`)
- **Single Root Env:** Local development uses a single root `.env` file (gitignored, copied from `.env.example`), loaded by both `backend/src/config/loadEnv.js` and `frontend/vite.config.js` (`envDir: '..'`). In production, Hostinger hPanel Environment Variables are used.

> Do not change Hostinger hosting settings or production environment variables without explicit user authorization.

---

## 2. Automatic Feature Development Workflow

For every feature request or bug fix:
1. Understand the requirement completely before editing code.
2. Inspect the relevant frontend and backend files and architecture.
3. Implement the requested change locally with minimal, focused edits (no unnecessary changes to unrelated files or existing behavior).
4. Start/run the application locally (`backend` + `frontend`) and verify the actual UI and API behavior.
5. Run automated tests (`npm test`) and relevant regression tests on existing features.
6. Run `npm run build --prefix frontend` and backend startup/API checks.
7. Fix all errors before proceeding.
8. Review the complete `git diff` and `git status` — exclude unrelated files, credentials, `.env` files, temporary scripts, backups, archives, and audit reports.

---

## 3. CRITICAL RULE — STRICT ALL-PASS GATE BEFORE `main` PUSH

AI **MUST NOT** commit or push any feature or bug-fix changes to `main` unless **ALL** mandatory checks below have successfully passed:

1. Feature implementation completed.
2. Local application starts successfully.
3. Requested feature works correctly.
4. Relevant UI and functionality tests **PASS**.
5. Automated test suite (`npm test`) and regression tests **PASS**.
6. Frontend production build (`npm run build --prefix frontend`) **PASS**.
7. Backend tests and startup checks **PASS** whenever backend files are modified.
8. Database migration validation **PASS** whenever database changes are involved.
9. No unresolved errors or merge conflicts.
10. `git diff` reviewed and contains only intended changes.
11. Security and credential checks **PASS** (no secrets, tokens, or `.env` staged).
12. All required deployment prerequisites are verified.

### Strict Decision Rule
- **ALL mandatory checks PASS** → AI may commit and push directly to `main`.
- **ANY mandatory check FAILS** → **STOP.** Do not push.
- **ANY mandatory check is BLOCKED or NOT VERIFIED** → **STOP.** Do not push.
- Never skip tests just to complete deployment.
- Never treat warnings as passing mandatory checks without investigating them.
- Never report an untested feature as successful.

### When a Check Fails
1. Stop the release process immediately.
2. Identify the exact failed check and explain the cause in simple language.
3. Fix the issue locally, then rerun the failed check and all affected checks.
4. Push to `main` only after every mandatory check passes.

---

## 4. Automatic Git Management

After all mandatory checks pass:
1. Ensure local `main` is synced safely with `origin/main` (`git fetch origin`). Never overwrite another developer's commits. If `origin/main` has new commits, rebase/merge safely and re-verify tests; if unresolved conflicts exist, **STOP** and do not push.
2. Stage **only** files related to the feature/fix (`git add <specific-files>`). Never stage `.env`, secrets, temporary files, backups, or unrelated files.
3. Create a clear, meaningful commit message.
4. Push directly to `origin main`. **Never force push (`--force` / `-f`).**
5. If Git authentication fails, stop and clearly explain the required authentication step to the user.

Before pushing, present the **Final Release Report**:
- Feature summary
- Modified files
- Local testing results
- Regression testing results
- Build results
- Security check results
- Overall `PASS` / `FAIL` / `BLOCKED` status

---

## 5. Database & Security Safety Rules

- Never run destructive SQL (`DROP`, `TRUNCATE`, `DELETE` on prod data) automatically.
- Never reset or modify production database data unnecessarily.
- Never use Sequelize `sync({ force: true })` or `sync({ alter: true })` in production.
- All schema changes must use reviewed, versioned Sequelize migrations in `backend/src/migrations/`.
- Do not assume a Git push automatically runs database migrations on Hostinger MySQL — coordinate/apply migrations cleanly before or during release.
- Never expose API keys, passwords, JWT secrets, S3 keys, or `.env` values in code, logs, commits, or responses.
- Never change production environment variables without explicit user authorization.
- If a feature requires risky or destructive database changes, **STOP** and ask the user for approval first.

---

## 6. Automatic Post-Push Production & Full-System Live Verification

Whenever backend code, database schemas, environment behavior, or frontend code is changed and pushed to `main`, it is a **mandatory permanent rule** to verify that the **entire live application**—not only the new change—is deployed and working properly:

1. Verify `origin/main` contains the new commit and Hostinger Git deployment completed.
2. Verify Hostinger frontend (`https://dashboard.tolii.in/login` and SPA routes) returns `200 OK` and serves the updated build without runtime errors.
3. Verify Hostinger backend (`https://dashboard-api.tolii.in/api/health`) is healthy (`200 OK`, `"database":"mysql"`).
4. **Full Backend & Integration Sanity Verification:** Whenever any backend file is modified, verify that **all** existing production subsystems remain healthy and unbroken alongside the new/changed endpoints (auth/CORS, projects, tickets, dashboard, releases, notifications, WhatsApp automation, storage/attachments, and `/mcp` when enabled) using safe non-destructive checks.
5. Verify every required database migration is applied on Hostinger MySQL (when DB changes were part of the release) before testing live endpoints that depend on new tables/columns.
6. Test the live production feature safely when safe test inputs/credentials are available.
7. Explicitly report anything that could not be verified (`BLOCKED` / `NOT VERIFIED`). Never assume or claim live success based solely on a local build or partial check.
