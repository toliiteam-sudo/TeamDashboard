# TOLII Team Workspace (`TeamDashboard`)

Internal issue tracking, QA handoff, team workload, and Flutter APK release management workspace built with **React 19 + Vite** (`frontend/`) and **Node.js + Express + Sequelize + MySQL** (`backend/`).

---

## Project Structure

```text
TeamDashboard/
├── backend/
│   ├── .env.example
│   ├── package.json
│   └── src/
│       ├── app.js                 # Express app, CORS, routes, static SPA serving
│       ├── server.js              # Entry point (DB auth + HTTP listen)
│       ├── config/                # Sequelize & CLI MySQL configuration
│       ├── controllers/           # Auth, tickets, attachments, releases, users, settings, dashboard
│       ├── middleware/            # JWT auth, role checks, Multer upload, error handler
│       ├── migrations/            # 12 Sequelize SQL migrations
│       ├── models/sql/            # 12 Sequelize models & associations
│       ├── routes/                # /api/auth, /api/tickets, /api/dashboard, /api/users, /api/releases, /api/settings
│       ├── scripts/               # seedAdmin.js, backupMysql.js, restoreMysqlBackup.js, etc.
│       ├── services/              # Local disk & S3-compatible attachment storage
│       └── utils/                 # Serializers, workload stats, notification helpers
├── frontend/
│   ├── .env.example
│   ├── vercel.json                # SPA rewrite rules for Vercel
│   ├── vite.config.js             # Dev proxy (/api & /uploads -> localhost:5000)
│   └── src/
│       ├── pages/                 # Dashboard, Kanban, All Tickets, Ticket Detail, Releases, Team, Settings, etc.
│       ├── components/            # Layout, UI primitives, modals
│       ├── context/AuthContext.jsx
│       └── services/api.js
└── render.yaml                    # Render deployment blueprint
```

---

## 1. Local PC Setup (After `git clone`)

### Prerequisites
- **Node.js LTS** (v20+ recommended) & **npm**
- **MySQL 8.0+** or **MariaDB 10.6+** running locally (default port `3306`)

### Step 1: Clone the repository and switch to `dev`
```bash
git clone <YOUR_GITHUB_REPO_URL>
cd TeamDashboard
git checkout dev
```

### Step 2: Configure backend environment
Copy `backend/.env.example` to `backend/.env`:
```bash
# Windows PowerShell
Copy-Item backend\.env.example backend\.env

# macOS / Linux
cp backend/.env.example backend/.env
```
Edit `backend/.env` for local development:
```env
PORT=5000
NODE_ENV=development
JWT_SECRET=replace_with_a_long_random_64_char_hex_string
JWT_EXPIRES_IN=7d
CLIENT_URL=http://localhost:5173
SERVE_FRONTEND=true

DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=tolii_workspace
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_SSL=false

STORAGE_PROVIDER=local
```

### Step 3: Create the SQL database
Run in MySQL / MariaDB:
```sql
CREATE DATABASE IF NOT EXISTS tolii_workspace
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
```

### Step 4: Install dependencies
```bash
npm install --prefix backend
npm install --include=dev --prefix frontend
```

### Step 5: Load tables & initial data (choose A or B)

**Option A — Fresh database (migrations + default admin seed):**
```bash
npm run db:migrate --prefix backend
npm run db:seed --prefix backend
```
Default seeded Administrator account (can be overridden via `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME` in env):
- **Email**: `admin@tolii.local`
- **Password**: `Admin@12345`

**Option B — Restore an existing `.sql` dump:**
```bash
# PowerShell
Get-Content path\to\tolii_workspace.sql -Raw | mysql -h 127.0.0.1 -P 3306 -u root -p tolii_workspace

# bash
mysql -h 127.0.0.1 -P 3306 -u root -p tolii_workspace < path/to/tolii_workspace.sql
```

### Step 6: Run the project

**Option 1 — Development mode (hot reload on frontend & backend):**
```bash
# Terminal 1 (Backend on http://localhost:5000)
npm run dev --prefix backend

# Terminal 2 (Frontend on http://localhost:5173)
npm run dev --prefix frontend
```
Open http://localhost:5173 in your browser.

**Option 2 — Single-server mode (Express serves built frontend):**
```bash
npm run build --prefix frontend
npm start --prefix backend
```
Open http://localhost:5000 in your browser.

---

## 2. Free-of-Cost Live Deployment Architecture

You can deploy the entire stack **100% free (no credit card required)**:

| Layer | Free Service | Free Tier Limits |
| :--- | :--- | :--- |
| **Frontend** | **Vercel** (Hobby) | Free static/Vite hosting, auto-SSL, global CDN |
| **Backend API** | **Render** (Free Web Service) | 750 hrs/month free (sleeps after 15 min idle; wakes in ~30–50s) |
| **SQL Database** | **TiDB Cloud Starter** (Serverless) | 5 GB storage, MySQL 8 compatible, TLS on port `4000`, no card needed |
| **Attachments (Optional)** | **Supabase Storage** (S3) or **Backblaze B2** | 1 GB (Supabase) / 10 GB (B2) free private S3 bucket |

> **Why external S3 storage matters on Render Free:** Render's free disk resets on every redeploy or restart. Keeping `STORAGE_PROVIDER=s3` ensures uploaded ticket images/videos persist permanently.

### Step A: Create Free SQL Database on TiDB Cloud
1. Sign up at [tidbcloud.com](https://tidbcloud.com/) (free, no credit card).
2. Create a **TiDB Cloud Starter** cluster.
3. In **Overview -> Connect**, copy:
   - `Host` (e.g. `gateway01.ap-southeast-1.prod.aws.tidbcloud.com`)
   - `Port` (`4000`)
   - `User` (e.g. `xxxx.root`)
   - `Password` (generate & save it)
4. Create the database `tolii_workspace` (via TiDB SQL Editor or MySQL CLI):
   ```sql
   CREATE DATABASE IF NOT EXISTS tolii_workspace CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```
5. From your local PC (with `DB_HOST`, `DB_PORT=4000`, `DB_USER`, `DB_PASSWORD`, `DB_SSL=true`, `DB_SSL_REJECT_UNAUTHORIZED=true` temporarily set, or using a temporary `.env.tidb`), run:
   - Fresh DB: `npm run db:migrate --prefix backend` and `npm run db:seed --prefix backend`
   - Or import your `.sql` dump directly into TiDB Cloud (`mysql --ssl-mode=VERIFY_IDENTITY -h <TIDB_HOST> -P 4000 -u <TIDB_USER> -p tolii_workspace < dump.sql`).

### Step B: Create Free Private S3 Storage (for Ticket Attachments)
1. Create a free project on **Supabase** (no credit card) -> **Storage** -> create a **private** bucket named `tolii-uploads`.
2. Go to **Project Settings -> Storage -> S3 Connection** and copy:
   - `S3_ENDPOINT` (`https://<project-ref>.supabase.co/storage/v1/s3`)
   - `S3_REGION` (e.g. `ap-south-1`)
   - `S3_ACCESS_KEY_ID` & `S3_SECRET_ACCESS_KEY` (generate S3 Access Keys in Supabase Storage settings)

### Step C: Deploy Backend API on Render (Free)
1. Push your code (`dev` or `main` branch) to GitHub.
2. Go to [render.com](https://render.com/) -> **New + -> Web Service** -> connect your GitHub repo.
3. Configure:
   - **Branch**: `dev` (or `main`)
   - **Root Directory**: `backend`
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Instance Type**: **Free**
   - **Health Check Path**: `/api/health`
4. Add **Environment Variables** on Render:
   - `NODE_ENV` = `production`
   - `SERVE_FRONTEND` = `false` (since Vercel serves the frontend)
   - `JWT_SECRET` = *(generate a strong 64-char random hex string)*
   - `JWT_EXPIRES_IN` = `7d`
   - `CLIENT_URL` = `https://<your-vercel-project>.vercel.app` *(update after Step D)*
   - `DB_HOST` = `<TiDB host>`
   - `DB_PORT` = `4000`
   - `DB_NAME` = `tolii_workspace`
   - `DB_USER` = `<TiDB user>`
   - `DB_PASSWORD` = `<TiDB password>`
   - `DB_SSL` = `true`
   - `DB_SSL_REJECT_UNAUTHORIZED` = `true`
   - `STORAGE_PROVIDER` = `s3`
   - `S3_ENDPOINT` = `<Supabase S3 endpoint>`
   - `S3_REGION` = `<Supabase S3 region>`
   - `S3_BUCKET` = `tolii-uploads`
   - `S3_ACCESS_KEY_ID` = `<S3 key id>`
   - `S3_SECRET_ACCESS_KEY` = `<S3 secret>`
   - `S3_FORCE_PATH_STYLE` = `true`
   - `S3_KEY_PREFIX` = `uploads/`
5. Deploy and verify `https://<your-render-service>.onrender.com/api/health` returns `{"status":"ok","service":"tolii-workspace-api","database":"mysql"}`.

### Step D: Deploy Frontend on Vercel (Free)
1. Go to [vercel.com](https://vercel.com/) -> **Add New -> Project** -> import the same GitHub repo.
2. Configure:
   - **Root Directory**: `frontend`
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
3. Add **Environment Variable** on Vercel:
   - `VITE_API_BASE_URL` = `https://<your-render-service>.onrender.com` *(no trailing slash)*
4. Deploy! `frontend/vercel.json` handles React Router refreshes automatically.
5. Copy your live Vercel URL (`https://<your-project>.vercel.app`) back into Render's `CLIENT_URL` environment variable and trigger a quick Render redeploy so CORS allows your Vercel domain.

> **Alternative (All-in-One on Render Free):** You can also deploy using the root [render.yaml](file:///d:/HVK%20STUDIOS/TeamDashboard/render.yaml) blueprint where Render serves both `frontend/dist` and `/api` from one URL (no Vercel needed).

---

## AI-Assisted Feature Development & Production Release Workflow

> **For Team Developers:**  
> **Just describe your feature request in Antigravity. AI handles coding, local testing, Git, deployment and production verification.**

Workspace rules in [AGENTS.md](file:///d:/HVK%20STUDIOS/TeamDashboard/AGENTS.md) are loaded automatically in every Antigravity session so developers never need to run manual Git commands, branches, PRs, or deployments.

### How the Workflow Runs Automatically
1. **Describe the Task:** Open Antigravity and write a normal English prompt describing the feature or bug fix.
2. **Automatic Local Development & Testing:** AI inspects the codebase, implements the change locally, runs the app locally, verifies the UI and functionality, runs regression checks, and runs production builds (`npm run build --prefix frontend` and backend checks).
3. **Strict All-Pass Gate Before `main` Push:** AI **must not** push to `main` if any mandatory check fails, is blocked, or is unverified. Every check (implementation, local startup, feature behavior, regression tests, builds, diff review, and secret scan) must pass first.
4. **Automatic Git Management:** Once all checks pass, AI stages only feature-related files (excluding `.env`, secrets, temporary files, and unrelated audit reports), commits with a clear message, safely syncs with `origin/main` without overwriting teammates' work or force-pushing, and pushes directly to `main`.
5. **Automatic Post-Push Verification:** After pushing to `main`, AI verifies `origin/main`, Vercel production deployment (`https://team-dashboard-tolii.vercel.app`), Render backend health (`https://teamdashboard-ggh8.onrender.com/api/health`), and live feature behavior (reporting anything that could not be verified).

### Project-Specific Deployment Architecture
- **GitHub Production Branch:** `main` *(do not use `dev` as the final deployment branch)*
- **Frontend:** React + Vite (`frontend/`) on **Vercel** (`https://team-dashboard-tolii.vercel.app`, branch: `main`, Root Directory: `frontend`)
- **Backend:** Node.js + Express (`backend/`) on **Render** (`https://teamdashboard-ggh8.onrender.com`, target branch: `main`)
- **Database:** TiDB Cloud (MySQL compatible, `tolii_workspace`)
- **File Storage:** Supabase Storage (private S3-compatible bucket `tolii-uploads`)

### Database & Security Safety Rules
- Never run destructive SQL automatically or reset production data.
- Never use Sequelize `sync({ force: true })` or `sync({ alter: true })` in production.
- Database schema changes must use reviewed, versioned Sequelize migrations in `backend/src/migrations/`.
- Do not assume a Git push automatically runs database migrations.
- Never expose API keys, passwords, JWT secrets, or commit `.env` files.
- Never change Render/Vercel hosting settings or production credentials without explicit authorization.
- Never force push or overwrite another developer's changes.
