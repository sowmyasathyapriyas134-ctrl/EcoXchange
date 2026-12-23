# EcoXchange – Phase 0 DevOps & Architecture Audit

> **Audit Date:** 2026-12-23  
> **Branch / HEAD:** `main` (`52cf4c5`)  
> **Scope:** Read-only repository audit prior to Dockerization, automated testing, CI/CD, and cloud deployment. No application logic or configuration files were modified during this phase.  
> **Security Note:** Real credentials and connection strings observed in repository files have been redacted below.

---

## 1. Executive Summary

EcoXchange is a full-stack waste-management and circular-economy platform structured as a two-package monorepo (`client/` and `server/`) without a root `package.json`, root `.gitignore`, Docker configuration, automated test suite, or CI/CD workflows.

The codebase has strong foundational building blocks (Helmet, `express-mongo-sanitize`, `express-rate-limit`, bcrypt password hashing, JWT auth, RBAC guards across 5 Mongoose account collections, Multer memory storage, Socket.IO auth middleware, and Razorpay HMAC helper). However, several **critical security issues**, **Docker compatibility blockers**, **missing observability/lifecycle hooks**, and **zero automated tests** must be addressed across Phases 1–7 before production deployment.

### Top Findings at a Glance

| Severity | Finding | Location |
|---|---|---|
| **Critical** | `client/.env` is committed/tracked in Git; `client/.env` and `client/.env.example` contain a `mongodb+srv://` Atlas URI (redacted) and `NEXTAUTH_SECRET` | `client/.env`, `client/.env.example`, missing root `.gitignore` |
| **Critical** | Razorpay webhook endpoint (`/api/payments/webhook`) reads `x-razorpay-signature` header but **never verifies it** against the raw request body; relies on body `razorpay_signature` instead | `server/src/routes/paymentRoutes.js` |
| **High** | `server/src/routes/paymentRoutes.js` `/verify` and `server/src/controllers/membershipController.js` `verifyMembershipPayment` do not verify resource ownership (`order.user` / `purchase.user` vs `req.user._id`) | `server/src/routes/paymentRoutes.js`, `server/src/controllers/membershipController.js` |
| **High** | `server/src/config/env.js` requires `FIREBASE_*` keys in production even though Firebase client auth has been removed (`client/src/lib/firebase.js` is a stub) | `server/src/config/env.js`, `client/src/lib/firebase.js` |
| **High** | `QR_SECRET` throws synchronously at module import time in two files, yet is not listed in `env.js` validation | `server/src/routes/deliveryRoutes.js`, `server/src/controllers/pickupController.js` |
| **High** | Socket.IO CORS defaults to `"*"` with `credentials: true`; `join` event allows any connected client to join any `userId` room | `server/src/config/socket.js` |
| **Medium** | No graceful shutdown (`SIGTERM`/`SIGINT`) and `EADDRINUSE` auto-port increment (`PORT + 1`), incompatible with containers and orchestrators | `server/src/server.js` |
| **Medium** | `/api/health` returns static HTTP 200 without checking MongoDB readiness | `server/src/routes/healthRoutes.js` |
| **Medium** | `errorMiddleware` reads `res.statusCode` instead of `err.statusCode`, masking thrown 4xx errors as HTTP 500 | `server/src/middleware/errorMiddleware.js` |
| **Medium** | `docsRoutes.js` mounts `swaggerUi.setup(swaggerSpec)` without `swaggerUi.serve`, breaking Swagger UI static assets | `server/src/routes/docsRoutes.js` |
| **Medium** | Zero automated test framework, unit tests, integration tests, or E2E tests configured | `client/package.json`, `server/package.json` |

---

## 2. Current Application Architecture

```mermaid
flowchart LR
    Browser["Browser (React 19 + Vite SPA)"] -->|HTTPS / REST + Bearer JWT| API["Express 4 API (Node.js CommonJS)"]
    Browser -->|WebSocket / Socket.IO| WS["Socket.IO Server"]
    API --> WS
    API -->|Mongoose 8| Mongo["MongoDB / MongoDB Atlas"]
    API -->|Multer memory buffer| Cloud["Cloudinary"]
    API -->|Orders & HMAC verify| Rzp["Razorpay"]
    API -->|HTTPS /v1/chat/completions| OAI["OpenAI API"]
    API -.->|Legacy optional| FB["Firebase Admin SDK"]
    API -.->|Optional SMTP| SMTP["Nodemailer / SMTP"]
```

### Runtime & Tooling Environment (Audited Host)

| Tool | Version / Status |
|---|---|
| Node.js | `v24.21.0` |
| npm | `11.19.0` |
| Docker CLI | `29.3.0` (`C:\Program Files\Docker\Docker\resources\bin\docker.exe`) |
| Docker Compose | Not available inside current sandbox (`~/.docker/config.json` access denied); verify outside sandbox during Phases 1–2 |
| Git | Branch `main`, commit `52cf4c5` |

### Application Stack & Entry Points

| Layer | Directory | Tech Stack | Module Type | Entry Point | Default Port |
|---|---|---|---|---|---|
| **Frontend** | `client/` | React 19, Vite 5.2, JavaScript, Tailwind CSS 3.4, React Router 7, TanStack Query 5, Zustand 4.5, Axios, Socket.IO Client 4.7, Leaflet / Google Maps, Recharts, Radix UI, Zod | ESM (`"type": "module"`) | `client/index.html` → `client/src/main.jsx` | `5173` (Vite dev proxy `/api` → `http://localhost:5000`) |
| **Backend** | `server/` | Node.js, Express 4.22, Mongoose 8.23, Socket.IO 4.8, JWT, bcryptjs, Multer 2.1, Cloudinary 2.10, Razorpay 2.9, Swagger (`swagger-jsdoc` + `swagger-ui-express`), Helmet 8.1, `express-rate-limit` 8.5, `express-mongo-sanitize` 2.2 | CommonJS (`"type": "commonjs"`) | `server/src/server.js` (HTTP + Socket.IO) / `server/src/app.js` (Express app) | `5000` (from `PORT` env) |

### Role & Multi-Collection Auth Model

Authentication uses JWT (`Authorization: Bearer <token>`) with payload `{ id, role, model }`. Accounts are split across **5 Mongoose collections** mapped in `server/src/utils/modelRegistry.js`:

- `User` (`citizen`, `trial_member`, `member`)
- `Supervisor` (`supervisor`)
- `DeliveryAgent` (`delivery_agent`)
- `Recycler` (`recycler`)
- `Admin` (`admin`)

---

## 3. Existing Folder Structure

```text
EcoXchange_2/
├── HLD.md, LLD.md, PRD.md
├── MarkDown_files/                # Existing design/audit docs (11 files)
├── client/
│   ├── .env, .env.example, .gitignore
│   ├── eslint.config.js, postcss.config.js, tailwind.config.js, vite.config.js
│   ├── index.html, package.json, package-lock.json
│   ├── inventory_report.py        # Auxiliary script
│   ├── public/                    # favicon.svg, icons.svg, robots.txt
│   └── src/
│       ├── api/                   # 13 API modules (155 apiClient calls)
│       ├── components/            # admin, ai, camera, common, errors, layout, loading, maps, notifications, qr, ui
│       ├── config/                # nav configs (6 roles) + permissions
│       ├── hooks/                 # queries + useDashboardNav, useOnlineStatus, useSocket
│       ├── layouts/               # Admin, Auth, Dashboard, Public, Role
│       ├── lib/                   # firebase (stub), query-client, razorpay, socket, utils
│       ├── pages/                 # 79 pages (admin, auth, delivery, member, public, recycler, supervisor, trial, error pages)
│       ├── providers/             # AppProviders, DashboardNav, Socket, Theme
│       ├── routes/                # Role-based route guards & definitions
│       ├── store/                 # 7 Zustand stores
│       └── utils/                 # mapUser, permissions, role
└── server/
    ├── .env, .env.example, .gitignore
    ├── check-indexes.js, tmp-health-check.js, write-seed.js
    ├── package.json, package-lock.json
    └── src/
        ├── app.js, server.js
        ├── config/                # cloudinary, db, env, firebaseAdmin, permissions, socket, swagger
        ├── controllers/           # 22 controllers
        ├── middleware/            # auth, error, guards, permission, requireAdmin, role, upload, validation
        ├── models/                # 33 Mongoose models
        ├── routes/                # 25 route modules (~167 route handlers)
        ├── seeds/                 # createAdmin, seedDemo, seedEcoXchangeDemo, seedMembershipPlans, seedRewards
        ├── services/              # email, notification, otp, payment, qr, wallet
        ├── utils/                 # ecoPoints, role hierarchy, user lookups, token, modelRegistry, phone
        ├── validations/           # authValidation, recyclerValidation
        └── *.js                   # Manual scripts: dbAudit, seed-check, seed-demo-data, testUserRoles, verifyAuthFlows, verifyPhase14
```

### Route Modules Inventory (25 files, ~167 route definitions)

| Mount Path | Router File | Endpoints |
|---|---|---|
| `/api/health` | `healthRoutes.js` | 1 |
| `/api/docs` | `docsRoutes.js` | 2 (note: missing `swaggerUi.serve`) |
| `/api/auth` | `authRoutes.js` | 9 |
| `/api/users` | `userRoutes.js` | 1 |
| `/api/wallet` | `walletRoutes.js` | 4 |
| `/api/pickups` | `pickupRoutes.js` | 14 |
| `/api/supervisor` | `supervisorRoutes.js` | 14 |
| `/api/notifications` | `notificationRoutes.js` | 3 |
| `/api/rewards` | `rewardRoutes.js` | 8 |
| `/api/membership` | `membershipRoutes.js` | 8 |
| `/api/analytics` | `analyticsRoutes.js` | 10 |
| `/api/recycler` | `recycleRoutes.js` | 7 |
| `/api/recycler/schedules` | `scheduleRoutes.js` | 7 |
| `/api/shipments` | `shipmentRoutes.js` | 5 |
| `/api/revenue` | `revenueRoutes.js` | 3 |
| `/api/marketplace` | `marketplaceRoutes.js` | 13 |
| `/api/waste` | `wasteRoutes.js` | 4 |
| `/api/ai` | `aiRoutes.js` | 1 |
| `/api/trial` | `trialRoutes.js` | 8 |
| `/api/cart` | `cartRoutes.js` | 4 |
| `/api/payments` | `paymentRoutes.js` | 3 |
| `/api/orders` | `orderRoutes.js` | 3 |
| `/api/dashboard` | `dashboardRoutes.js` | 4 |
| `/api/delivery` | `deliveryRoutes.js` | 15 |
| `/api/admin` | `adminRoutes.js` | 17 |

---

## 4. Ports & Network Configuration

| Service | Default Port | Notes |
|---|---|---|
| Vite dev server (`client`) | `5173` | Proxies `/api` to `http://localhost:5000` |
| Express + Socket.IO (`server`) | `5000` | Configured via `process.env.PORT`; fallback increments to `5001` on `EADDRINUSE` (must remove for containers) |
| MongoDB (local dev option) | `27017` | External MongoDB Atlas used for production |
| Nginx (planned `client` container) | `80` (or `8080` non-root) | Serves built static `dist/`, SPA fallback to `index.html` |

---

## 5. External Dependencies & Package Hygiene

### External Services

- **MongoDB / MongoDB Atlas** — Primary database (33 Mongoose models)
- **Cloudinary** — Image storage for waste/pickup/delivery proofs and marketplace product images (Multer `memoryStorage`, 5 MB limit)
- **Razorpay** — Membership upgrades and marketplace checkout payments
- **OpenAI API** — AI assistant chat (`/api/ai/chat`, native `https.request` to `api.openai.com/v1/chat/completions`, default model `gpt-4o-mini`)
- **Google Maps / Leaflet** — Map visualization (`@googlemaps/js-api-loader`, `leaflet`, `react-leaflet`)
- **Firebase Admin SDK** — Legacy optional phone-token verification (client Firebase stubbed out)
- **SMTP / Nodemailer** — Password reset emails (console fallback when unconfigured)
- **Twilio / Fast2SMS** — Optional SMS OTP providers referenced in `otpService.js`

### Dependency Hygiene Issues

1. **Unused server dependencies** (0 `require()` calls in `server/src/`):
   - `connect-mongo`, `cookie-parser`, `express-session`, `morgan`, `passport`, `passport-google-oauth20`
2. **Unlisted optional runtime imports** in `server/src/services/otpService.js`:
   - `twilio` and `axios` are `require()`d dynamically when `OTP_PROVIDER` is `"twilio"` or `"fast2sms"`, but neither is declared in `server/package.json`
3. **React 19 peer dependency note** (`client/package.json`):
   - `react` is `^19.0.0` while `react-leaflet` is `^4.2.1` and `vite` is `^5.2.11`. Clean installs (`npm ci` inside Docker/CI) should be validated for peer dependency conflicts without blindly forcing `--legacy-peer-deps` unless required.
4. **No backend lint or test scripts** in `server/package.json`:
   - Only `dev`, `start`, and `seed` exist.
5. **No frontend test script** in `client/package.json`:
   - Only `dev`, `build`, `preview`, and `lint` (`eslint src --max-warnings 0`) exist.
   - Note: baseline `npm --prefix client run lint` did not complete within 32s in the sandbox and was canceled; will be verified during Phase 3/5.

---

## 6. Environment Variables

### Backend (`server/`) — Referenced in `server/src/`

| Variable | Required in Prod? | Purpose | Audit Notes |
|---|---|---|---|
| `NODE_ENV` | Yes | `development` / `test` / `production` | Controls error stack traces, `env.js`, OTP `devOtp` exposure |
| `PORT` | Optional (`5000`) | HTTP + Socket.IO listen port | Must bind `0.0.0.0` in Docker (default Node `listen(PORT)` binds IPv6/all) |
| `MONGODB_URI` | **Yes** (always) | MongoDB / Atlas connection string | Validated in `env.js` and `db.js` |
| `JWT_SECRET` | **Yes** (always) | JWT signing/verification secret | Validated in `env.js`; used in `generateToken.js`, `guards.js`, `socket.js` |
| `JWT_EXPIRES_IN` | Defined in `.env.example` | Token expiry | **Not used** — `generateToken.js` hardcodes `"7d"` |
| `QR_SECRET` | **Yes** (runtime crash if unset) | HMAC-SHA256 secret for delivery QR | Throws at module load in `deliveryRoutes.js` & `pickupController.js`; missing from `env.js` |
| `CLIENT_URL` | **Yes** (prod) | CORS & Socket.IO allowed origin | Single string only; needs comma-separated support for multiple origins / Vercel previews |
| `API_BASE_URL` | Optional | Swagger server URL | Defaults to `http://localhost:5000` |
| `RAZORPAY_KEY_ID` | **Yes** (prod) | Razorpay API key ID | Validated in `env.js` |
| `RAZORPAY_KEY_SECRET` | **Yes** (prod) | Razorpay secret & HMAC verify | Validated in `env.js` |
| `RAZORPAY_WEBHOOK_SECRET` | Missing | Webhook HMAC secret | Should be added when fixing `/api/payments/webhook` |
| `CLOUDINARY_CLOUD_NAME` | **Yes** (prod) | Cloudinary cloud name | Falls back to base64 Data URI silently on failure |
| `CLOUDINARY_API_KEY` | **Yes** (prod) | Cloudinary API key | Same as above |
| `CLOUDINARY_API_SECRET` | **Yes** (prod) | Cloudinary API secret | Same as above |
| `OPENAI_API_KEY` | Optional | OpenAI chat completions API key | Returns 503 if unset |
| `OPENAI_MODEL` | Optional | Model override | Defaults to `gpt-4o-mini` |
| `FIREBASE_PROJECT_ID` | Currently **Yes** (prod) | Firebase Admin SDK | Contradicts stubbed client Firebase — revisit requirement |
| `FIREBASE_CLIENT_EMAIL` | Currently **Yes** (prod) | Firebase Admin SDK | Same as above |
| `FIREBASE_PRIVATE_KEY` | Currently **Yes** (prod) | Firebase Admin SDK | Newline unescaping via `.replace(/\\n/g, "\n")` |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Optional | Alternative Firebase JSON cred | Checked in `firebaseAdmin.js` |
| `GOOGLE_APPLICATION_CREDENTIALS` | Optional | ADC fallback for Firebase | Checked in `firebaseAdmin.js` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional | Password reset emails | Logs raw reset token to console when unset! |
| `OTP_PROVIDER` | Optional (`console`) | `console` / `twilio` / `fast2sms` / `bypass` | `twilio`/`fast2sms` packages missing from `package.json` |
| `OTP_BYPASS`, `DEMO_OTP` | Optional | Demo/test OTP bypass | **Must** be forced `false` in production |
| `ECO_DEMO_AUTH` | Optional | Enables phone-only login in `firebaseAuthController` | **Must** be forced `false` in production |
| `DELIVERY_COMPLETION_RADIUS` | Optional (`500`) | GPS completion radius in meters | Used in `deliveryRoutes.js` |
| `SESSION_SECRET`, `GOOGLE_CLIENT_*`, `DATABASE_URL`, `CLOUDINARY_URL`, `USE_MOCK_AI` | Listed in `.env.example` | Legacy / unused in current `server/src/` | Audit/clean up during documentation & hardening |

### Frontend (`client/`) — Referenced via `import.meta.env.*`

| Variable | Used In | Notes |
|---|---|---|
| `VITE_API_URL` | `client/src/api/axios.js`, `client/src/lib/socket.js` | Defaults to `/api` in `axios.js` (good for Nginx reverse proxy!), **build-time** Vite variable |
| `VITE_SOCKET_URL` | `client/src/lib/socket.js` | Falls back to `VITE_API_URL` minus `/api`, or hardcoded `http://localhost:5000` (must change to `window.location.origin` or env) |
| `VITE_RAZORPAY_KEY_ID` | `client/src/lib/razorpay.js` | Public Razorpay Checkout key ID |
| `VITE_GOOGLE_MAPS_API_KEY` | Maps component | Public client key (restrict by HTTP referrer in Google Cloud) |

> **Leaked / misplaced variables in `client/.env` and `client/.env.example`:** Both contain `DATABASE_URL` (a `mongodb+srv://` Atlas URI — **REDACTED**), `NEXTAUTH_SECRET`, and `NEXTAUTH_URL`, none of which are used by Vite! `client/.env` is also tracked in Git. These credentials must be rotated immediately and removed from Git tracking and `.env.example`.

---

## 7. Existing Testing Coverage

| Type | Current State |
|---|---|
| Backend unit tests | **None** (0%). No Jest, Vitest, or Supertest installed |
| Backend integration tests | **None**. Only standalone manual scripts (`server/src/verifyAuthFlows.js`, `server/src/verifyPhase14.js`, `server/src/testUserRoles.js`) that connect directly to live `process.env.MONGODB_URI` and exit with `0`/`1` |
| Frontend unit/component tests | **None** (0%). No Vitest or React Testing Library installed |
| End-to-end tests | **None** (0%). No Playwright or Cypress installed |
| Coverage reporting | **None** |
| CI test execution | **None** (no `.github/workflows/`) |

---

## 8. Potential Docker & Container Compatibility Issues

1. **Missing root & incomplete `.gitignore` / `.dockerignore`**: No root `.gitignore` exists, and `client/.gitignore` does not ignore `.env`. Without `.dockerignore` files, `node_modules`, `.env`, and `dist` would bloat build context and leak secrets into images.
2. **Vite build-time env injection**: `VITE_*` variables are baked into static JS bundles at `npm run build` time. Changing API URLs requires either build args (`ARG VITE_API_URL`) or routing through relative `/api` via Nginx reverse proxy (Docker Compose).
3. **Hardcoded localhost fallback in `client/src/lib/socket.js`**: Falls back to `"http://localhost:5000"`, which breaks in remote/Docker deployments when `VITE_SOCKET_URL` and `VITE_API_URL` are empty or relative (`/api`).
4. **Synchronous throw on missing `QR_SECRET`**: Importing `app.js` crashes immediately if `QR_SECRET` is unset (breaks container smoke checks without full env, and breaks unit tests that import `app`).
5. **`EADDRINUSE` auto-port hopping**: `server/src/server.js` falls back to `DEFAULT_PORT + 1`, which masks misconfiguration in containers where port `5000` is mapped.
6. **No graceful shutdown**: Missing `SIGTERM`/`SIGINT` handlers to drain HTTP requests, close Socket.IO, and disconnect Mongoose cleanly during container restarts or Render redeploys.
7. **Health check lacks DB readiness**: `/api/health` returns `200` even when MongoDB is disconnected (`readyState !== 1`). Needs readiness state (or separate `/api/health/ready` / enhanced payload) so Compose/Render health checks are meaningful.
8. **No `vercel.json` / `render.yaml` / SPA rewrite config**: Currently no SPA rewrite rule exists for Vercel (`/* → /index.html`), and no Render service manifest exists.
9. **Local file persistence**: Multer uses `memoryStorage()` and uploads go to Cloudinary — backend is stateless! No persistent local uploads volume is needed in production (only optional MongoDB volume if running local MongoDB in dev Compose).
10. **Docker CLI Compose plugin check**: Inside the current Windows sandbox, `docker compose` reports unknown command due to denied access to `~/.docker/config.json`. Must be verified outside sandbox during Phase 1/2.
11. **`swagger.js` relative `apis` path**: Uses `apis: ["./src/routes/*.js"]` — depends on working directory being `server/`. Dockerfile `WORKDIR /app` matches this safely.

---

## 9. Security Concerns & Code-Level Bugs Found

### Critical
1. **Committed secrets in Git**: `client/.env` is tracked in Git and both `client/.env` and `client/.env.example` contain a MongoDB Atlas URI (`mongodb+srv://...`, redacted) plus unused `NEXTAUTH_SECRET`. **Action required:** rotate MongoDB Atlas credentials, remove `client/.env` from Git tracking, purge secrets from `client/.env.example`, and consider `git filter-repo`/BFG history cleanup.
2. **Unverified Razorpay webhook signature**: `POST /api/payments/webhook` in `server/src/routes/paymentRoutes.js` reads `req.headers["x-razorpay-signature"]` and ignores it, checking `body.razorpay_signature` instead. Must verify HMAC-SHA256 over the raw request body using `RAZORPAY_WEBHOOK_SECRET` and `crypto.timingSafeEqual`.

### High
3. **Payment verification IDOR**: Neither `POST /api/payments/verify` nor `POST /api/membership/verify-payment` verifies that the order/purchase belongs to `req.user._id`.
4. **Demo order/payment bypass risk**: `POST /api/payments/create-order` returns a fake `demo_order_*` whenever Razorpay keys are absent (not gated to non-production). `membershipController.js` skips signature verification when neither `NODE_ENV === "production"` nor `RAZORPAY_KEY_SECRET` is set.
5. **Socket.IO CORS & room isolation**: `origin: process.env.CLIENT_URL || "*"` combined with `credentials: true` is unsafe; `socket.on("join", (userId) => ...)` allows joining arbitrary user rooms without checking `socket.user?.id === String(userId)`.
6. **Weak/missing auth-specific rate limiting**: Global limiter is 500 requests / 15 min, with no strict limiter on `/api/auth/login`, `/api/auth/register`, `/api/auth/verify-otp`, `/api/auth/forgot-password`, or `/api/auth/reset-password`.
7. **Sensitive data logged to stdout**:
   - `emailService.js` logs `Raw Token: ${rawToken}` and reset URL when SMTP is unconfigured (must guard with `NODE_ENV !== "production"`).
   - `otpService.js` logs raw OTP + phone number in console fallback.
8. **OpenAI prompt-injection / data scope**: `aiChatController.js` checks keyword substrings (`"admin"`, `"all users"`, etc.) for recyclers, which is brittle, and sends full Mongoose documents (`schedules`, `shipments`, `ledgerCredits`) directly to OpenAI without stripping unnecessary PII/fields.
9. **Timing-unsafe HMAC comparisons**: `paymentService.js` and `deliveryRoutes.js` compare HMAC signatures with `===` / `!==` instead of `crypto.timingSafeEqual`.

### Medium
10. **Schema/value mismatches spotted during audit**:
    - `wasteController.js` increments `streakCount`, whereas `User.js` defines `streak`.
    - `deliveryRoutes.js` sets `member.streakCount`, `member.role = "member"`, and `member.membershipStatus = "active"`, whereas `User.js` enums are `role: ["citizen","recycler","supervisor","admin","vendor"]` and `membershipStatus: ["trial","member"]`.
11. **Broken Swagger UI mount**: `docsRoutes.js` omits `swaggerUi.serve`.
12. **`errorMiddleware.js` status code bug**: Uses `res.statusCode` instead of `err.statusCode || err.status`.
13. **Silent Cloudinary fallback**: `config/cloudinary.js` silently returns a base64 Data URI on missing credentials or upload error even in production (could bloat MongoDB documents up to the 16 MB BSON limit).
14. **Plaintext OTP storage**: `Otp.js` stores OTP codes in plaintext instead of SHA-256 hashes (though TTL expires after 5 min and max 3 attempts).
15. **Hardcoded JWT expiry**: `generateToken.js` ignores `process.env.JWT_EXPIRES_IN`.
16. **Unused `env.js` production requirement**: `FIREBASE_*` required in prod even though client Firebase is removed; `QR_SECRET` omitted from `env.js`.
17. **CORS single-origin limitation**: `app.js` only reads a single `process.env.CLIENT_URL` and always keeps `localhost:3000` / `localhost:5173` allowed even in production.
18. **Missing `trust proxy`**: Express does not call `app.set("trust proxy", 1)`, so behind Nginx/Render reverse proxies `express-rate-limit` and `req.ip` will see the proxy IP instead of the client IP.
19. **Non-deterministic `aiChatController.js` HTTP call**: Uses raw `https.request` with no timeout (risk of hanging connections and failing timeout tests).

---

## 10. Deployment Requirements (Target Architecture)

| Component | Target Platform | Key Requirements |
|---|---|---|
| **Frontend** | Vercel | Root dir `client/`, build `npm run build`, output `dist/`, `vercel.json` SPA rewrite (`/(.*) → /index.html`), build env `VITE_API_URL`, `VITE_SOCKET_URL`, `VITE_RAZORPAY_KEY_ID`, `VITE_GOOGLE_MAPS_API_KEY` |
| **Backend** | Render | Root dir `server/`, build `npm ci`, start `npm start`, health check `/api/health`, persistent WebSocket support for Socket.IO, `trust proxy` enabled, graceful `SIGTERM` handling |
| **Database** | MongoDB Atlas | Network access allowlist (Render egress IPs or controlled access), least-privilege DB user, rotated credentials |
| **File Storage** | Cloudinary | API keys via Render env secrets; disable base64 fallback in production |
| **Payments** | Razorpay | Live/test keys in Render + Vercel; webhook URL pointing to `/api/payments/webhook` with `RAZORPAY_WEBHOOK_SECRET` |

---

## 11. Recommended Phased Execution Roadmap

1. **Phase 1 – Dockerization**: `client/Dockerfile` (multi-stage Node + Nginx, SPA routing, security headers, caching, `/api` proxy option), `server/Dockerfile` (multi-stage Node LTS Alpine, prod deps only, non-root user, healthcheck), `.dockerignore` files, plus minimal container-readiness fixes (`SIGTERM`/`SIGINT` graceful shutdown, remove `EADDRINUSE` port hop, DB-aware `/api/health`, `trust proxy`).
2. **Phase 2 – Docker Compose**: `docker-compose.yml`, `docker-compose.dev.yml`, `docker-compose.prod.yml` with internal networking, health checks, restart policies, environment templates, and smoke verification.
3. **Phase 3 – Automated Testing**: Backend (Vitest/Jest + Supertest + `mongodb-memory-server`), Frontend (Vitest + React Testing Library), E2E (Playwright), mocks for Razorpay/OpenAI/Cloudinary, coverage ≥ 70%.
4. **Phase 4 – AI-Assisted QA**: `docs/AI_TESTING_STRATEGY.md` + optional dev-only test-gap suggestion script (no PII, no prod data, deterministic assertions only).
5. **Phase 5 – GitHub Actions CI**: `.github/workflows/ci.yml` (install with caching, lint, unit/integration tests, coverage, builds, Docker build & Compose smoke test).
6. **Phase 6 – Continuous Deployment**: `.github/workflows/cd.yml` (gated on CI pass & approved branch, Vercel + Render deploy hooks/CLI, post-deploy health & smoke tests, `vercel.json` & `render.yaml`).
7. **Phase 7 – Security & Production Hardening**: Fix webhook HMAC verification, payment ownership/IDOR checks, `timingSafeEqual`, Socket.IO room auth & CORS, auth rate limits, `errorMiddleware` status codes, Swagger `serve`, Cloudinary prod fail-fast, OpenAI timeout, secret cleanup, `npm audit`.
8. **Phase 8 – Documentation**: `README.md`, `docs/DOCKER_GUIDE.md`, `docs/DEPLOYMENT_GUIDE.md`, `docs/CI_CD_GUIDE.md`, `docs/AI_TESTING_STRATEGY.md`, `docs/PRODUCTION_CHECKLIST.md` with Mermaid diagrams.

---

## 12. Immediate User Actions Recommended (Out-of-Band)

1. **Rotate credentials**: Because `client/.env` and `client/.env.example` contain a MongoDB Atlas URI (`mongodb+srv://...`, redacted) and are tracked in Git, rotate the MongoDB Atlas database user password immediately.
2. **Confirm Phase 1 scope**: Confirm whether the container-readiness tweaks (graceful shutdown, removing `EADDRINUSE` port hop, DB-aware `/api/health`, `trust proxy`, `client/src/lib/socket.js` fallback URL) should be applied in Phase 1 alongside the Dockerfiles, and whether `FIREBASE_*` should be made optional in `env.js`.
3. **Confirm test stack**: Approve **Jest + Supertest + `mongodb-memory-server`** (backend, CommonJS-friendly) vs **Vitest** (matches frontend), and **Vitest + React Testing Library** (frontend) + **Playwright** (E2E).

