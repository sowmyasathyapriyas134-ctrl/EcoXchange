# EcoXchange – CI/CD Guide

## 1. CI Pipeline Architecture (`.github/workflows/ci.yml`)

```mermaid
flowchart LR
    Trigger["Push (main/develop/feature/**) / PR to main / Manual"] --> Backend["Stage A: Backend (Jest + Coverage + Security)"]
    Trigger --> Frontend["Stage B: Frontend (Vitest + Coverage + Build)"]
    Frontend --> E2E["Stage C: Playwright E2E (Chromium)"]
    Backend --> Docker["Stage D: Docker Build & Compose Validation"]
    Frontend --> Docker
```

## 2. Triggers
- Push to `main`, `develop`, `feature/**`, and `fix/**` branches.
- Pull requests targeting `main`.
- Manual `workflow_dispatch`.

## 3. Pipeline Stages

| Stage | Job | Checks | Artifacts |
|---|---|---|---|
| **A** | `backend` | `npm ci`, `npm run test:coverage` (Jest + `mongodb-memory-server`), `npm run test:security` | `backend-coverage` |
| **B** | `frontend` | `npm ci --legacy-peer-deps`, `npm run test:coverage` (Vitest + RTL), `npm run build` | `frontend-coverage`, `frontend-dist` |
| **C** | `e2e` | Playwright Chromium install, `npm run test:e2e` against `frontend-dist` | `playwright-report` (on failure) |
| **D** | `docker` | Build `ecoxchange-server:ci` & `ecoxchange-client:ci`, validate base/dev/prod Compose configs | None (no image push in CI) |

## 4. Required GitHub Secrets (CI)
**None.** All CI tests run against `mongodb-memory-server` with synthetic test environment variables defined inline in `.github/workflows/ci.yml`. Production credentials are never used in CI.

## 5. Security Controls
- Least-privilege permissions: `permissions: contents: read`.
- Job timeouts: `15–20` minutes.
- Concurrency cancellation for superseded runs on the same branch.
- Dependency caching via `actions/setup-node@v4`.
- AI QA suggestions are **not** executed automatically in CI.
- No Docker images are pushed and no deployments occur in CI.

## 6. Investigating Failed Jobs
1. Open the failed GitHub Actions run and inspect the red job log.
2. For E2E failures, download the `playwright-report` artifact (HTML report, screenshots, traces).
3. For coverage review, download `backend-coverage` or `frontend-coverage`.
4. Reproduce locally with:
   - `npm --prefix server run test:coverage`
   - `npm --prefix server run test:security`
   - `npm --prefix client run test:coverage`
   - `npm --prefix client run build`
   - `npm --prefix client run test:e2e`

