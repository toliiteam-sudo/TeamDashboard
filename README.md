# TOLII Team Dashboard

Production issue tracking, QA handoff, team workload, and Flutter APK release management workspace built with **React 19 + Vite 6** (`frontend/`) and **Node.js + Express + Sequelize + MySQL** (`backend/`), hosted on **Hostinger**.

---

## Production Architecture

| Component | Live Target | Details |
| :--- | :--- | :--- |
| **Frontend** | https://dashboard.tolii.in | React 19 + Vite 6 (`frontend/`), SPA fallback via [frontend/public/.htaccess](file:///d:/HVK%20STUDIOS/TeamDashboard/frontend/public/.htaccess), `VITE_API_BASE_URL=https://dashboard-api.tolii.in` |
| **Backend API** | https://dashboard-api.tolii.in | Node.js + Express + Sequelize (`backend/`), `SERVE_FRONTEND=false`, `CLIENT_URL=https://dashboard.tolii.in`, health check `/api/health` |
| **Database** | Hostinger MySQL (`127.0.0.1:3306`) | Versioned Sequelize migrations in `backend/src/migrations/` |
| **File Storage** | Supabase Private S3 (`tolii-uploads`) or Local Disk | Controlled via `STORAGE_PROVIDER=s3` (or `local` + `UPLOAD_DIR`), streamed through JWT-protected backend proxy |
| **Git Production Branch** | `main` | Hostinger Git deploys directly from `main` |

---

## Project Structure

```text
TeamDashboard/
├── .env.example                 # Single unified environment template (copy to root .env for local dev)
├── .gitignore
├── AGENTS.md                    # Automatic AI-managed development & release rules
├── package.json                 # Unified root scripts (build, start, test, db:migrate, db:seed)
├── backend/
│   ├── package.json
│   ├── tests/                   # Automated backend API & CORS tests (`node --test`)
│   └── src/
│       ├── app.js               # Express app, CORS, security headers, API routes, optional SPA serving
│       ├── server.js            # Entry point (loads root .env, authenticates MySQL, listens on PORT)
│       ├── config/
│       │   ├── loadEnv.js       # Unified loader for root .env (platform env vars always win in prod)
│       │   ├── sequelize.js     # MySQL / TLS connection pool
│       │   └── sequelizeConfig.js
│       ├── controllers/         # Auth, tickets, attachments, releases, users, settings, dashboard
│       ├── middleware/          # JWT auth, role checks, Multer upload, error handler
│       ├── migrations/          # 15 versioned Sequelize SQL migrations
│       ├── models/sql/          # 13 Sequelize models & associations
│       ├── routes/              # /api/auth, /api/tickets, /api/dashboard, /api/users, /api/releases, /api/settings
│       ├── scripts/             # backupMysql.js, restoreMysqlBackup.js, seedAdmin.js, exportS3Attachments.js, migrateUploadsToS3.js
│       ├── services/            # Local disk & S3-compatible private attachment storage
│       └── utils/               # Serializers, workload stats, notification helpers, role permissions, HTML sanitizer
└── frontend/
    ├── package.json
    ├── vite.config.js           # Reads root .env (`envDir: '..'`) & proxies /api + /uploads in dev
    ├── index.html
    ├── public/
    │   └── .htaccess            # Apache/LiteSpeed SPA routing rules for Hostinger
    ├── tests/                   # Automated frontend API retry/error-handling tests (`node --test`)
    └── src/
        ├── App.jsx              # Routes & auth guards
        ├── context/             # AuthContext
        ├── services/            # api.js (cold-start retry, timeout, friendly errors, attachment blob loader)
        ├── components/          # Layout, UI primitives, Kanban calendar, rich text editor, mention input, modals
        ├── pages/               # Dashboard, Kanban, All Tickets, Ticket Detail, My Tasks, Team, Releases, Notifications, Settings, Help
        └── utils/               # Formatters, breadcrumbs, permissions, rich-text helpers
```

---

## Developer Guide — 1-Time Local PC Setup

> **For Team Developers:**  
> **Just describe your feature request in Antigravity. AI handles coding, local testing, Git, deployment and production verification.**

Every new developer only needs to do this **once** after cloning the repository:

### Prerequisites
- **Node.js LTS** (v20+ / v22+ recommended) & **npm**
- **MySQL 8.0+** or **MariaDB 10.6+** running locally on `127.0.0.1:3306`

### Step 1: Clone `main`
```bash
git clone https://github.com/toliiteam-sudo/TeamDashboard.git
cd TeamDashboard
```

### Step 2: Create the Single Root `.env`
Copy `.env.example` to `.env` at the **repository root** (only ONE `.env` file is needed for both frontend and backend; it is gitignored):

```powershell
# Windows PowerShell
Copy-Item .env.example .env
```
```bash
# macOS / Linux
cp .env.example .env
```

Update your local database credentials and a random `JWT_SECRET` in `.env`:
```env
PORT=5000
NODE_ENV=development
SERVE_FRONTEND=true
CLIENT_URL=http://localhost:5173
VITE_API_BASE_URL=
JWT_SECRET=replace_with_64_char_random_hex_secret
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=tolii_workspace
DB_USER=root
DB_PASSWORD=your_local_mysql_password
DB_SSL=false
STORAGE_PROVIDER=local
```

### Step 3: Install Dependencies
```bash
npm run build
```
*(Installs frontend + backend dependencies and runs `vite build`. For local dev with backend devDependencies such as `sequelize-cli`, also run `npm install --prefix backend` once.)*

### Step 4: Create Local Database, Migrate & Seed Admin
Run in local MySQL / MariaDB:
```sql
CREATE DATABASE IF NOT EXISTS tolii_workspace
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
```
Then apply migrations and seed an admin user:
```bash
npm run db:migrate
npm run db:seed
```
Default local seeded Administrator (`SEED_ADMIN_*` env overrides supported):
- **Email:** `admin@tolii.local`
- **Password:** `Admin@12345`

### Step 5: Run Locally & Run Automated Tests
```bash
# Development mode (Terminal 1: Backend on :5000, Terminal 2: Vite HMR on :5173)
npm run dev --prefix backend
npm run dev --prefix frontend

# Or single-server mode (Express serves built frontend/dist on http://localhost:5000)
npm start

# Run automated backend + frontend test suites
npm test
```

---

## AI-Assisted Feature Development & Production Release Workflow

Workspace rules in [AGENTS.md](file:///d:/HVK%20STUDIOS/TeamDashboard/AGENTS.md) load automatically in every Antigravity session:

1. **Describe the Request:** Write a plain-English prompt in Antigravity describing the feature or bug fix.
2. **Local Implementation & Verification:** AI edits only relevant files, runs the app locally, verifies UI/API behavior, runs `npm test` and `npm run build --prefix frontend`.
3. **Strict All-Pass Gate Before `main` Push:** AI **never** pushes to `main` if any mandatory check fails, is blocked, or is unverified.
4. **Automatic Git Push to `main`:** Once every check passes and the diff & security scan are clean, AI commits and pushes directly to `origin main`. Hostinger deploys automatically from `main`.
5. **Mandatory Full Live Production Verification:** Whenever any backend or frontend change is deployed, AI **must** verify that **all** live systems work cleanly—not just the single changed endpoint—including `https://dashboard.tolii.in/login`, `https://dashboard-api.tolii.in/api/health`, CORS/auth guards, all existing core features (projects, tickets, dashboard, releases, WhatsApp, storage), and the newly updated feature/endpoints, reporting any item that could not be verified.

### Hostinger Production Environment Variables
In Hostinger hPanel (**Environment variables**), never commit `.env`—set production values directly in hPanel:
- **Frontend (`dashboard.tolii.in`):** `VITE_API_BASE_URL=https://dashboard-api.tolii.in`
- **Backend (`dashboard-api.tolii.in`):** `NODE_ENV=production`, `SERVE_FRONTEND=false`, `CLIENT_URL=https://dashboard.tolii.in`, `APP_PUBLIC_URL=https://dashboard.tolii.in`, `JWT_SECRET`, `JWT_EXPIRES_IN=7d`, `DB_HOST=127.0.0.1`, `DB_PORT=3306`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SSL`, `STORAGE_PROVIDER`, `S3_*` (or `UPLOAD_DIR`), `WHATSAPP_ENABLED=true`, and `WHATSAPP_AUTH_SECRET`.

### Database & Security Safety Rules
- Never run destructive SQL automatically or reset production data.
- Never use Sequelize `sync({ force: true })` or `sync({ alter: true })` in production.
- Schema changes require reviewed, versioned Sequelize migrations in `backend/src/migrations/`.
- Never assume Git push runs database migrations automatically.
- Never expose secrets or commit `.env`, backups, or temporary files.
- Never force push or overwrite another developer's commits.
