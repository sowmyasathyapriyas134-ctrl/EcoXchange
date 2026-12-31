# EcoXchange – Phase 6.6 CI/CD Implementation (Render + Vercel)

## 1. Deployment Architecture

All CI and CD jobs live inside `.github/workflows/ci.yml` (`EcoXchange CI`):
- **CI jobs (preserved unchanged):**
  - `backend` (`Backend Tests & Coverage`)
  - `frontend` (`Frontend Tests & Build`)
  - `e2e` (`Playwright E2E Smoke Tests`) — `needs: frontend`
  - `docker` (`Docker Build & Compose Validation`) — `needs: [backend, frontend]`
- **Production CD jobs (push to `main` only):**
  - `deploy-backend` (`Deploy Backend (Render)`) — `needs: [backend, frontend, e2e, docker]`
  - `deploy-frontend` (`Deploy Frontend (Vercel)`) — `needs: [backend, frontend, e2e, docker, deploy-backend]`
  - `verify-deployment` (`Post-Deployment Verification`) — `needs: [deploy-backend, deploy-frontend]`

## 2. Production Deployment Gates
- Condition: `if: github.event_name == 'push' && github.ref == 'refs/heads/main'`
- Pull requests, failed CI runs, skipped CI jobs, and cancelled CI runs **never** deploy.
- Exact commit SHA (`github.sha`) is sent to Render (`commitId`) and checked out for Vercel.
- Concurrency group `production-deploy` with `cancel-in-progress: false` prevents overlapping production deploys.

## 3. GitHub Secrets & Variables

### Secrets
- `RENDER_API_KEY` — Render REST API key
- `RENDER_SERVICE_ID` — Existing Render backend service ID
- `VERCEL_TOKEN` — Vercel CLI auth token
- `VERCEL_ORG_ID` — Vercel org/team ID
- `VERCEL_PROJECT_ID` — Vercel project ID (Root Directory = `client`)

### Variables
- `BACKEND_HEALTH_URL` — `https://ecoxchange-7emx.onrender.com/health` (or `/api/health` for DB-aware readiness)
- `FRONTEND_URL` — `https://<your-vercel-domain>`

## 4. Rollback Procedures
- **Render:** Dashboard -> Service -> Events/Deploys -> **Rollback to this deploy**.
- **Vercel:** Dashboard -> Deployments -> previous healthy production build -> **Promote to Production**.

## 5. Implementation vs Verification Status
- **Implementation complete:** `.github/workflows/ci.yml` updated with `deploy-backend`, `deploy-frontend`, and `verify-deployment`.
- **Production deployment verified:** **Not yet run** — awaiting user approval, GitHub Secrets/Variables configuration, and push to `main`.
