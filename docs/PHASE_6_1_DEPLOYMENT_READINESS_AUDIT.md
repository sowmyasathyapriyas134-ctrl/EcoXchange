# EcoXchange – Phase 6.1 Production Deployment Readiness Audit

> **Audit Date:** 2026-12-29  
> **Repository:** `sowmyasathyapriyas134-ctrl/EcoXchange`  
> **Branch:** `main`  
> **Scope:** Read-only audit prior to deployment. No application, Docker, or workflow files were modified.  
> **Deployment Target:** Frontend on **Vercel** · Backend on **Railway** · Database on **MongoDB Atlas** · CI/CD on **GitHub Actions**

---

## 1. Repository Structure Overview

Two-package monorepo (no root `package.json`):

```text
EcoXchange/
├── .github/workflows/ci.yml       # 4-job GitHub Actions CI pipeline
├── .gitignore, .env.example
├── docker-compose.yml, docker-compose.dev.yml, docker-compose.prod.yml
├── client/                        # React 19 + Vite 5.2 + Tailwind CSS (ESM)
│   ├── Dockerfile, nginx.conf.template, .dockerignore, .env.example
│   ├── package.json, package-lock.json, vite.config.js, vitest.config.js, playwright.config.js
│   ├── e2e/smoke.spec.js
│   └── src/                       # api, components, config, hooks, layouts, lib, pages (79), providers, routes, store, tests, utils
├── server/                        # Node.js + Express 4.22 + Mongoose 8.23 + Socket.IO 4.8 (CommonJS)
│   ├── Dockerfile, .dockerignore, .env.example, .env.production.example
│   ├── package.json, package-lock.json, jest.config.js
│   ├── src/                       # app.js, server.js, config, controllers (22), middleware, models (33), routes (25), services, utils, validations
│   └── tests/                     # security-phase1.test.js, unit.test.js, auth.test.js, rbac-and-workflows.test.js, phase4-critical-paths.test.js
├── scripts/ai-qa/                 # analyzer.js, generator.js, qa-report.js (offline, $0)
└── docs/                          # DevOps, testing, CI/CD, and AI QA documentation
```

---

## 2. Frontend Readiness (Vercel)

| Check | Finding | Status |
|---|---|---|
| **Root directory** | `client` | Ready |
| **Build command** | `npm run build` (`vite build`) | Ready (verified locally) |
| **Output directory** | `dist` | Ready |
| **Install command** | `npm ci --legacy-peer-deps` (due to unused `react-leaflet@4.2.1` declaring `peer react@^18` alongside `react@^19`) | **Needs config** in Vercel Install Command |
| **SPA fallback routing** | **No `vercel.json` or `client/vercel.json` exists** (`/(.*) -> /index.html` required for React Router deep links) | **Blocker** |
| **Hardcoded localhost URLs** | Removed from `client/src/lib/socket.js` in Phase 1 (falls back to `window.location.origin`) | Ready |
| **API base URL** | `client/src/api/axios.js` reads `import.meta.env.VITE_API_URL` (falls back to `/api`) | Ready — set `VITE_API_URL=https://<railway-domain>/api` in Vercel |
| **Socket.IO URL** | `client/src/lib/socket.js` reads `import.meta.env.VITE_SOCKET_URL`, then strips `/api` from `VITE_API_URL` | Ready |
| **Frontend env vars** | `VITE_APP_NAME`, `VITE_APP_URL`, `VITE_API_URL`, `VITE_SOCKET_URL`, `VITE_RAZORPAY_KEY_ID`, `VITE_GOOGLE_MAPS_API_KEY`, `VITE_ENABLE_PHONE_AUTH`, `VITE_ENABLE_DEMO_AUTH` | Ready (public browser vars only; no DB/secrets) |

---

## 3. Backend Readiness (Railway)

| Check | Finding | Status |
|---|---|---|
| **Root directory** | `server` (or Dockerfile build at `server/Dockerfile`) | Ready |
| **Start command** | `npm start` (`node src/server.js`) | Ready |
| **Port binding** | Uses `process.env.PORT` (default `5000`) and binds `process.env.HOST \|\| "0.0.0.0"` (`server/src/server.js`) | Ready |
| **Graceful shutdown** | Handles `SIGTERM` and `SIGINT` (Socket.IO -> HTTP -> Mongoose, 10s safety timeout) | Ready |
| **Liveness endpoint** | `GET /api/health/live` -> `200 { success: true, status: "alive", uptime }` | Ready |
| **Readiness endpoint** | `GET /api/health` -> `200` when `mongoose.connection.readyState === 1`, `503` otherwise | Ready (use as Railway healthcheck path) |
| **Trust proxy** | `app.set("trust proxy", 1)` in production (override via `TRUST_PROXY`) | Ready |
| **CORS** | `server/src/config/cors.js` reads comma-separated `ALLOWED_ORIGINS` and `CLIENT_URL`; blocks wildcards and localhost in production | Ready |
| **Socket.IO** | Requires valid JWT, checks user existence & suspension, restricts `join` to caller's own `userId`, shares CORS allowlist | Ready |
| **Payments (Razorpay)** | Timing-safe HMAC verify, raw-body webhook signature check (`x-razorpay-signature` + `RAZORPAY_WEBHOOK_SECRET`), IDOR ownership checks, demo orders return `503` in production | Ready (needs `RAZORPAY_WEBHOOK_SECRET`) |
| **Uploads (Cloudinary)** | Multer `memoryStorage` (5 MB limit), image MIME filter; stateless (no local disk volume needed) | Ready (note: remove/disable prod base64 fallback in Phase 7) |
| **Railway config** | No `railway.json` or `railway.toml` exists yet | Optional / Recommended |

### Environment Variables (`server/src/config/env.js` & `server/.env.production.example`)
- **Required always:** `MONGODB_URI`, `JWT_SECRET`, `QR_SECRET`
- **Required in production:** `CLIENT_URL`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
- **Strongly recommended in production:** `RAZORPAY_WEBHOOK_SECRET` (webhook fails closed with `401` if unset), `ALLOWED_ORIGINS` (comma-separated HTTPS origins), `NODE_ENV=production`, `TRUST_PROXY=1`, `OTP_BYPASS=false`, `ECO_DEMO_AUTH=false`
- **Optional:** `OPENAI_API_KEY`, `OPENAI_MODEL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `API_BASE_URL`, `DELIVERY_COMPLETION_RADIUS`, `SHUTDOWN_TIMEOUT_MS`
- **Legacy optional:** `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (`firebaseAuthController.js` is unmounted)

---

## 4. Database Readiness (MongoDB Atlas)

- `server/src/config/db.js` connects via `process.env.MONGODB_URI` using Mongoose `8.23.1`.
- Graceful disconnect runs on `SIGTERM`/`SIGINT` (`server/src/server.js`).
- **No database credentials exist in `client/`** (verified in Phase 1 & Phase 5).
- **Action required:** Rotate the previously exposed Atlas password (from historical Git commits of `client/.env`), ensure Railway egress IPs (or scoped network rule) are allowed in Atlas Network Access, and use a dedicated least-privilege database user.

---

## 5. CI/CD Audit (`.github/workflows/ci.yml`)

| Job ID | Needs | What It Runs |
|---|---|---|
| `backend` | — | `npm ci`, `npm run test:coverage`, `npm run test:security`, uploads `backend-coverage` |
| `frontend` | — | `npm ci --legacy-peer-deps`, `npm run test:coverage`, `npm run build`, uploads `frontend-coverage` & `frontend-dist` |
| `e2e` | `frontend` | Downloads `frontend-dist`, installs Chromium, runs `npm run test:e2e`, uploads `playwright-report` on failure |
| `docker` | `backend`, `frontend` | Builds `ecoxchange-server:ci` & `ecoxchange-client:ci`, validates base/dev/prod Compose configs |

- **How CD can depend on CI:** Create `.github/workflows/cd.yml` triggered by `workflow_run` on `EcoXchange CI` completing with `conclusion == 'success'` on branch `main` (plus optional `workflow_dispatch`), deploying backend (Railway) and frontend (Vercel) and running post-deploy smoke checks against `GET /api/health`.

---

## 6. Security Issues & Blockers Before Deployment

| Severity | Issue | Remediation |
|---|---|---|
| **Critical** | Local `server/.env` has a weak 10-character `JWT_SECRET` | Generate a new strong secret (`>= 64` hex chars) exclusively in Railway dashboard |
| **Critical** | Historical Git commit contained `client/.env` Atlas URI | Rotate MongoDB Atlas password before going live |
| **High** | `RAZORPAY_WEBHOOK_SECRET` not yet configured | Add in Railway & Razorpay Webhook dashboard |
| **High** | Missing `vercel.json` / `client/vercel.json` SPA rewrite | Add rewrite `/(.*) -> /index.html` in Phase 6.2 |
| **Medium** | `react-leaflet@4.2.1` peer conflict with React 19 | Set Vercel Install Command to `npm ci --legacy-peer-deps` |
| **Medium** | `emailService.js` console token fallback & `cloudinary.js` base64 fallback | Address in Phase 7 hardening |

---

## 7. Exact Files Requiring Changes in Phase 6.2

1. `client/vercel.json` — SPA fallback rewrite (`/(.*) -> /index.html`) + basic security headers.
2. `server/railway.json` *(optional)* — Dockerfile builder, `/api/health` healthcheck path, restart policy.
3. `.github/workflows/cd.yml` — Post-CI deployment workflow gated to `main` after `EcoXchange CI` passes, plus post-deploy smoke test against `/api/health`.

---

## 8. Required Manual Dashboard Setup

1. **MongoDB Atlas:** Rotate DB user password; verify Network Access allows Railway connections.
2. **Railway:** Create project from `sowmyasathyapriyas134-ctrl/EcoXchange` (`main`), set root directory to `server`, set all required production env vars (new strong `JWT_SECRET`, `QR_SECRET`, `MONGODB_URI`, `CLIENT_URL`, `ALLOWED_ORIGINS`, `RAZORPAY_*`, `CLOUDINARY_*`, `NODE_ENV=production`, `TRUST_PROXY=1`).
3. **Vercel:** Import `sowmyasathyapriyas134-ctrl/EcoXchange` (`main`), set Root Directory to `client`, Install Command to `npm ci --legacy-peer-deps`, Build Command to `npm run build`, Output Directory to `dist`, and set `VITE_API_URL=https://<railway-domain>/api` + `VITE_RAZORPAY_KEY_ID`.
4. **Razorpay:** Register webhook URL `https://<railway-domain>/api/payments/webhook` with the same `RAZORPAY_WEBHOOK_SECRET` stored in Railway.
5. **GitHub Secrets (for `cd.yml`):** Add only the tokens needed for deployment hooks/CLIs (e.g. `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `RAILWAY_TOKEN` or deploy webhook URLs).

---

## 9. Recommended Deployment Sequence

1. Rotate Atlas password and verify DB access.
2. Add `client/vercel.json`, `server/railway.json`, and `.github/workflows/cd.yml` (Phase 6.2).
3. Deploy **backend** to Railway first; verify `GET https://<railway-domain>/api/health` returns `200` with `"db":"connected"`.
4. Deploy **frontend** to Vercel with `VITE_API_URL` pointing to the Railway domain.
5. Update Railway `CLIENT_URL` and `ALLOWED_ORIGINS` with the exact Vercel production URL and redeploy backend.
6. Configure Razorpay webhook URL and run post-deployment smoke tests (auth, CORS, Socket.IO, SPA deep links).

