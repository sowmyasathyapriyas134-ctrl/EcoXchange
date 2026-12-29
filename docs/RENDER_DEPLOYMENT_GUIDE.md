# EcoXchange – Render Backend Deployment Guide

> **Platform:** Render (existing deployed backend — **do not create a duplicate service or migrate to Railway**)  
> **Database:** MongoDB Atlas  
> **Frontend (planned):** Vercel  
> **CI/CD:** GitHub Actions (`.github/workflows/ci.yml`)

---

## 1. Verified Render Service Configuration

| Setting | Recommended Value | Code Verification |
|---|---|---|
| **Root Directory** | `server` | `server/package.json` holds all backend deps & scripts |
| **Runtime** | Node.js 20 LTS (or Docker: `server/Dockerfile`) | `server/Dockerfile` uses `node:20-alpine` |
| **Build Command** | `npm ci` (or `npm ci --omit=dev` for Node runtime) | `server/package-lock.json` is synchronized (includes `socket.io-client` devDep) |
| **Start Command** | `npm start` (`node src/server.js`) | Verified in `server/package.json` & `server/Dockerfile` |
| **Port Handling** | Automatic via `process.env.PORT` (default `5000`) | Verified in `server/src/server.js` (no `EADDRINUSE` port hopping) |
| **Host Binding** | `0.0.0.0` (`process.env.HOST \|\| "0.0.0.0"`) | Verified in `server/src/server.js` |
| **Health Check Path** | `/api/health` | Returns `200` when MongoDB connected (`readyState === 1`), `503` otherwise |
| **Liveness Probe** | `/api/health/live` | Always returns `200` when process is up |
| **Trust Proxy** | `1` in production (`TRUST_PROXY=1`) | Verified in `server/src/app.js` (needed for Render reverse proxy & rate limits) |
| **Graceful Shutdown** | `SIGTERM` / `SIGINT` (Socket.IO -> HTTP -> Mongoose, 10s timeout) | Verified in `server/src/server.js` |

---

## 2. Production Environment Variables (Render Dashboard)

Never commit production values to GitHub.

### Required in Production
- `NODE_ENV=production`
- `MONGODB_URI` — MongoDB Atlas connection string (use rotated credentials)
- `JWT_SECRET` — **NEW** strong random secret (`>= 64` hex chars; do **not** reuse local 10-char secret)
- `QR_SECRET` — Production HMAC-SHA256 secret for delivery QR verification
- `CLIENT_URL` — Exact HTTPS Vercel frontend URL (no trailing slash)
- `ALLOWED_ORIGINS` — Comma-separated HTTPS allowed origins (e.g. Vercel prod domain)
- `RAZORPAY_KEY_ID` — Razorpay key ID
- `RAZORPAY_KEY_SECRET` — Razorpay secret key
- `RAZORPAY_WEBHOOK_SECRET` — **Required** for `POST /api/payments/webhook` raw-body HMAC check (fails closed with `401` if unset)
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`

### Recommended Flags
- `TRUST_PROXY=1`
- `OTP_BYPASS=false`
- `ECO_DEMO_AUTH=false`

### Optional
- `OPENAI_API_KEY`, `OPENAI_MODEL` (defaults to `gpt-4o-mini`; `/api/ai/chat` returns `503` if unset)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
- `API_BASE_URL` (Swagger server URL)
- `DELIVERY_COMPLETION_RADIUS` (default `500` meters)
- `SHUTDOWN_TIMEOUT_MS` (default `10000` ms)
- `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (optional legacy — `firebaseAuthController.js` is unmounted)

---

## 3. External Service Connectivity

- **MongoDB Atlas:** Allow Render egress IPs in Atlas Network Access (or scoped IP rule); verify `GET https://<render-url>/api/health` returns `"db":"connected"`.
- **Socket.IO:** Shares `server/src/config/cors.js` allowlist with Express. Requires valid JWT handshake token, verifies user is not suspended, and restricts `join` to the authenticated user's own `userId`.
- **Cloudinary:** Stateless uploads via Multer `memoryStorage` (5 MB image limit).
- **Razorpay:** Configure webhook URL `https://<render-url>/api/payments/webhook` with the same `RAZORPAY_WEBHOOK_SECRET` stored in Render. Demo order fallback is disabled in production (`503`).

---

## 4. Avoiding Duplicate Deployments with GitHub Actions

Render enables **Auto-Deploy on Git push** by default. To gate deployments on CI passing:
1. In **Render Dashboard -> Service -> Settings -> Build & Deploy**, set **Auto-Deploy** to **No (Off)**.
2. Copy the service's **Deploy Hook URL** (treat it as a secret!).
3. Add it to **GitHub Repository Secrets** as `RENDER_DEPLOY_HOOK_URL`.
4. Trigger that webhook from `.github/workflows/cd.yml` **only after** `EcoXchange CI` succeeds on `main`, then poll `https://<render-url>/api/health` until `200` with `"db":"connected"`.

---

## 5. Rollback Procedure

1. Open **Render Dashboard -> Service -> Events / Deploys**.
2. Locate the last known healthy deployment.
3. Click **Rollback to this deploy** (Render restores the previous container build immediately).
4. Verify `GET https://<render-url>/api/health` returns `200` and `"db":"connected"`.
5. If an env var caused the outage, restore the previous env value and trigger a manual redeploy.

---

## 6. Remaining Blockers Before Production Go-Live

1. Rotate the previously exposed MongoDB Atlas password (from historical Git commits).
2. Ensure Render uses a **new strong `JWT_SECRET`** (not the 10-char local value).
3. Configure **`RAZORPAY_WEBHOOK_SECRET`** in both Render and Razorpay Dashboard.
4. Set exact Vercel HTTPS URL in Render **`CLIENT_URL`** and **`ALLOWED_ORIGINS`** once Vercel frontend is deployed.
5. Note: Git tracking check confirms zero `.env` files are tracked in GitHub.

