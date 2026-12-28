# EcoXchange – AI-Assisted Testing Strategy

## 1. Purpose
Use AI-assisted QA tooling to continuously identify untested API endpoints, negative/boundary cases, and security regression scenarios while keeping **100% of pass/fail decisions deterministic**.

## 2. Prioritization & Coverage Milestones

| Milestone | Backend Target | Focus |
|---|---|---|
| **Baseline (Phase 3)** | `41.04%` stmts / `42.12%` lines | Auth, RBAC, core workflows, payment HMAC & IDOR |
| **Milestone 1** | `50%` | P0 gaps: `uploadMiddleware`, `membershipController`, `paymentRoutes`, `authController` password reset, `rewardController` CRUD |
| **Milestone 2** | `60%` | P1 gaps: `deliveryRoutes` (QR/proof/GPS), `supervisorController`, `adminController` |
| **Milestone 3** | `70%` | P2 gaps: `marketplaceController`, `orderController`, `recycleController`, analytics |

Frontend follows a progressive path starting with route guards, auth store, wallet, login/register, and role dashboards toward a long-term `70%` target.

## 3. Running the AI QA Workflow

```powershell
# 1. Run static codebase analysis (offline, $0)
node scripts/ai-qa/analyzer.js

# 2. Generate structured test suggestions (offline deterministic mode, $0)
node scripts/ai-qa/generator.js

# Optional: use OpenAI dev-only mode (requires explicit opt-in)
# $env:AI_QA_PROVIDER="openai"; $env:OPENAI_API_KEY="sk-..."; node scripts/ai-qa/generator.js

# 3. Generate QA dashboard summary
node scripts/ai-qa/qa-report.js
```

## 4. Governance Rules
1. Never send `.env` files, secrets, production data, or PII to an external AI model.
2. Never let an AI model mark a failing test as passing.
3. Review every generated test case for meaningful behavioral assertions before merging into `server/tests/`, `client/src/tests/`, or `client/e2e/`.
4. Keep `reports/ai-qa/` out of production Docker images and treat it as a development/CI artifact.

## 5. Known Limitations
- The static analyzer matches route paths using regex/substring heuristics; some dynamically mounted or aliased routes may appear as "untested" until explicitly covered.
- OpenAI mode is opt-in only and is not called during automated CI tests to avoid cost and non-determinism.

