#!/usr/bin/env node
"use strict";

/**
 * EcoXchange QA Dashboard / Summary Generator
 * Combines static analysis and suggestions into reports/ai-qa/qa-dashboard.json.
 * Clearly distinguishes verified deterministic results from AI suggestions.
 */

const fs = require("fs");
const path = require("path");
const { analyze } = require("./analyzer");

const ROOT = path.resolve(__dirname, "..", "..");
const OUT_DIR = path.join(ROOT, "reports", "ai-qa");

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function buildDashboard() {
  const analysis = readJsonIfExists(path.join(OUT_DIR, "analysis.json")) || analyze();
  const suggestions = readJsonIfExists(path.join(OUT_DIR, "suggestions.json"));

  const dashboard = {
    generatedAt: new Date().toISOString(),
    verifiedDeterministicResults: {
      note: "Populated from actual test runner executions.",
      suites: {
        backendJest: "See docs/AI_TEST_REPORT.md",
        securityRegression: "See docs/AI_TEST_REPORT.md",
        frontendVitest: "See docs/AI_TEST_REPORT.md",
        playwrightE2E: "See docs/AI_TEST_REPORT.md",
      },
    },
    staticAnalysis: analysis.totals,
    securityChecks: analysis.securityChecks,
    aiSuggestionsPendingReview: suggestions ? suggestions.suggestions.length : 0,
    aiProvider: suggestions ? suggestions.provider : "not-run",
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const outPath = path.join(OUT_DIR, "qa-dashboard.json");
  fs.writeFileSync(outPath, JSON.stringify(dashboard, null, 2));
  console.log(`[ai-qa:report] Wrote ${path.relative(ROOT, outPath)}`);
  return dashboard;
}

if (require.main === module) {
  buildDashboard();
}

module.exports = { buildDashboard };

