# EcoXchange – AI-Assisted Testing Architecture

```mermaid
flowchart TD
    Repo["EcoXchange Codebase (routes, controllers, models, pages)"] --> Analyzer["scripts/ai-qa/analyzer.js (Static Analysis)"]
    Analyzer --> AnalysisJSON["reports/ai-qa/analysis.json"]
    AnalysisJSON --> Generator["scripts/ai-qa/generator.js (Provider-Independent)"]
    Generator -->|"Default: $0 / offline"| Det["Deterministic Rule Engine"]
    Generator -.->|"Optional dev-only opt-in"| OAI["OpenAI API (Sanitized metadata only)"]
    Det --> SugJSON["reports/ai-qa/suggestions.json"]
    OAI -.-> SugJSON
    SugJSON --> Review["Human Review & Validation"]
    Review --> Suites["Jest / Vitest / Playwright Test Suites"]
    Suites --> Report["scripts/ai-qa/qa-report.js → qa-dashboard.json & docs/AI_TEST_REPORT.md"]
```

## Components

| Component | File | External Cost | Purpose |
|---|---|---|---|
| **Static Analyzer** | `scripts/ai-qa/analyzer.js` | `$0` (local) | Scans routes, controllers, pages, and existing tests to find untested endpoints & security gaps |
| **Suggestion Generator** | `scripts/ai-qa/generator.js` | `$0` default (OpenAI opt-in) | Produces structured JSON test suggestions (`suggested_pending_review`), never auto-executes |
| **QA Dashboard Reporter** | `scripts/ai-qa/qa-report.js` | `$0` (local) | Merges static analysis and suggestion counts into `reports/ai-qa/qa-dashboard.json` |

## Safety & Privacy Controls
- **No paid dependency added:** Uses Node.js built-ins (`fs`, `path`, `https`).
- **Prompt sanitization:** Redacts `mongodb+srv://`, `sk-*`, and `rzp_*` patterns before any optional external AI call.
- **Timeout & retry:** 15s request timeout with 2 attempts; falls back gracefully to deterministic local rules.
- **Human-in-the-loop:** Suggestions are never executed automatically; final pass/fail comes strictly from deterministic runners (`jest`, `vitest`, `playwright`, `node --test`).
- **No frontend key exposure:** `OPENAI_API_KEY` is never exposed to `client/`.

