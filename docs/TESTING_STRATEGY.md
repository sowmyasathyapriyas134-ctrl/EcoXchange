# EcoXchange – Automated Testing Strategy

## 1. Testing Pyramid & Technology Stack

| Layer | Framework / Tools | Location | Purpose |
|---|---|---|---|
| **Backend Unit & Integration** | Jest, Supertest, `mongodb-memory-server` | `server/tests/` | Isolated API, RBAC, workflow, payment, and unit tests against in-memory MongoDB |
| **Security Regression** | Node.js `node:test` runner | `server/tests/security-phase1.test.js` | Fast, deterministic Phase 1 security & readiness checks (17 tests) |
| **Frontend Unit & Component** | Vitest, React Testing Library, `@testing-library/jest-dom`, `jsdom` | `client/src/tests/` | Route guards, Zustand auth store, role utilities, UI components, loading/error/interaction states |
| **End-to-End (E2E)** | Playwright (Chromium) | `client/e2e/` | Browser-level smoke tests, navigation, and unauthorized access prevention |

## 2. Database & External Service Isolation

- **Never connects to production MongoDB Atlas.** Backend integration tests spin up an ephemeral `mongodb-memory-server` instance per suite and drop/clear collections between tests.
- **External services mocked or disabled** via `server/tests/setup.js`:
  - `OPENAI_API_KEY` unset (AI route tested for deterministic `503` response).
  - `CLOUDINARY_*` unset (no external uploads).
  - `RAZORPAY_KEY_ID` unset; `RAZORPAY_KEY_SECRET` & `RAZORPAY_WEBHOOK_SECRET` set to synthetic test values for HMAC verification tests.
  - `FIREBASE_*` unset.
- **Zero real financial transactions** are executed.

## 3. Coverage Baseline & Roadmap Toward ≥ 70%

Coverage enforcement thresholds are intentionally **measured before being enforced** so the CI pipeline stays honest. Current baseline coverage highlights:

- **Backend Jest:** `40.55%` statements / `41.63%` lines (with `100%` on `calculateEcoPoints.js`, `canManageRole.js`, `rolePermissions.js`, `generateToken.js`, `findUserByEmail.js`, `recyclerValidation.js`).
- **Frontend Vitest:** `2.77%` statements overall (across all 79 pages/components), with `100%` on `PrivateRoute.jsx`, `RoleRoute.jsx`, `AdminProtectedRoute.jsx`, `auth.store.js`, `ApiError.jsx`, and `93.58%` on `WalletPage.jsx`.

### Priority Expansion Plan (Phase 4 AI-Assisted QA)
1. **Backend:** Expand tests for `deliveryRoutes.js` (QR scan, proof upload MIME/size validation, GPS radius completion), `recycleController.js`, `supervisorController.js`, `marketplaceController.js`, `orderController.js`, `adminController.js`, and `membershipController.js`.
2. **Frontend:** Add component tests for `LoginPage` submission/error states, `RegisterPage`, `TrialDashboardPage`, `MemberDashboardPage`, `MembershipPage`, `SupervisorVerificationsPage`, and `MarketplacePage`.
3. **E2E:** Expand Playwright specs with mocked API routes (`page.route`) covering full authenticated journeys for trial, member, supervisor, delivery agent, recycler, and admin roles.

## 4. Commands

```powershell
# Backend Jest + coverage
npm --prefix server test
npm --prefix server run test:coverage

# Backend Phase 1 security regression suite
npm --prefix server run test:security

# Frontend Vitest + coverage
npm --prefix client test
npm --prefix client run test:coverage

# Playwright E2E (install Chromium once with: npx --prefix client playwright install chromium)
npm --prefix client run test:e2e
```

