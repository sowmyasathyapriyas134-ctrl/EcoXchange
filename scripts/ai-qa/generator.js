#!/usr/bin/env node
"use strict";

/**
 * EcoXchange Provider-Independent AI Test Suggestion Generator
 *
 * Safety & Privacy Guarantees:
 * - Default mode is deterministic local rule-based generation (ZERO cost, ZERO API key).
 * - Optional OpenAI mode requires BOTH AI_QA_PROVIDER=openai and OPENAI_API_KEY in env.
 * - Never sends secrets, .env contents, production data, or PII.
 * - Validates structured JSON output schema before saving suggestions.
 * - NEVER auto-executes generated tests; all suggestions require human review.
 */

const fs = require("fs");
const path = require("path");
const https = require("https");
const { analyze } = require("./analyzer");

const ROOT = path.resolve(__dirname, "..", "..");
const OUT_DIR = path.join(ROOT, "reports", "ai-qa");

function sanitizeForPrompt(text) {
  return String(text || "")
    .replace(/mongodb\+srv:\/\/\S+/gi, "[REDACTED_URI]")
    .replace(/sk-[A-Za-z0-9_-]{10,}/g, "[REDACTED_KEY]")
    .replace(/rzp_(live|test)_[A-Za-z0-9]+/gi, "[REDACTED_RZP]");
}

function buildDeterministicSuggestions(analysis) {
  const suggestions = [];
  const buckets = analysis.untestedEndpointsByPriority || {};

  for (const priority of ["P0", "P1", "P2"]) {
    const list = (buckets[priority] || []).slice(0, 5);
    for (const ep of list) {
      suggestions.push({
        id: `${priority}-${ep.method}-${ep.path}`.replace(/[^A-Za-z0-9_-]/g, "_"),
        priority,
        target: `${ep.method} ${ep.path} (${ep.file})`,
        framework: "jest+supertest",
        source: "deterministic-rule-engine",
        status: "suggested_pending_review",
        cases: [
          "Positive: returns expected 2xx status with valid auth and payload",
          "Negative: returns 401 when JWT token is missing or expired",
          "RBAC: returns 403 when called with an unauthorized role",
          "Validation: returns 400 on malformed IDs or missing required fields",
        ],
      });
    }
  }

  return suggestions;
}

function validateSuggestions(items) {
  if (!Array.isArray(items)) return false;
  return items.every(
    (s) =>
      s &&
      typeof s.target === "string" &&
      typeof s.priority === "string" &&
      Array.isArray(s.cases)
  );
}

function callOpenAiWithTimeout(prompt, apiKey, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            'You are a QA automation engineer. Return JSON: { "suggestions": [{ "priority": "P0|P1|P2", "target": "...", "framework": "jest+supertest|vitest|playwright", "cases": ["..."] }] }',
        },
        { role: "user", content: sanitizeForPrompt(prompt) },
      ],
    });

    const req = https.request(
      {
        hostname: "api.openai.com",
        path: "/v1/chat/completions",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          "Content-Length": Buffer.byteLength(payload),
        },
        timeout: timeoutMs,
      },
      (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => {
          if (res.statusCode >= 400) {
            return reject(new Error(`OpenAI HTTP ${res.statusCode}`));
          }
          try {
            const parsed = JSON.parse(body);
            const content = parsed.choices?.[0]?.message?.content || "{}";
            resolve(JSON.parse(content));
          } catch (e) {
            reject(e);
          }
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error("AI QA request timed out"));
    });
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

async function generate() {
  const analysisPath = path.join(OUT_DIR, "analysis.json");
  const analysis = fs.existsSync(analysisPath)
    ? JSON.parse(fs.readFileSync(analysisPath, "utf8"))
    : analyze();

  const provider = (process.env.AI_QA_PROVIDER || "deterministic").toLowerCase();
  const apiKey = process.env.OPENAI_API_KEY;
  let suggestions = buildDeterministicSuggestions(analysis);
  let usedProvider = "deterministic-local";

  if (provider === "openai" && apiKey) {
    const prompt = `Suggest prioritized test cases for these untested EcoXchange endpoints (no code or secrets): ${JSON.stringify(
      {
        P0: (analysis.untestedEndpointsByPriority.P0 || []).slice(0, 5),
        P1: (analysis.untestedEndpointsByPriority.P1 || []).slice(0, 5),
      }
    )}`;

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const result = await callOpenAiWithTimeout(prompt, apiKey);
        if (validateSuggestions(result.suggestions)) {
          suggestions = result.suggestions.map((s) => ({
            ...s,
            source: "openai",
            status: "suggested_pending_review",
          }));
          usedProvider = "openai";
          break;
        }
      } catch (err) {
        console.warn(`[ai-qa:generate] OpenAI attempt ${attempt} failed: ${err.message}`);
      }
    }
  }

  const output = {
    generatedAt: new Date().toISOString(),
    provider: usedProvider,
    requiresHumanReview: true,
    note: "AI suggestions are NOT executed automatically and do NOT represent verified pass/fail results.",
    suggestions,
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const outPath = path.join(OUT_DIR, "suggestions.json");
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2));
  console.log(`[ai-qa:generate] Wrote ${path.relative(ROOT, outPath)} (${suggestions.length} suggestions via ${usedProvider})`);
  return output;
}

if (require.main === module) {
  generate().catch((err) => {
    console.error("[ai-qa:generate] Fatal error:", err.message);
    process.exit(1);
  });
}

module.exports = { generate, sanitizeForPrompt, validateSuggestions };

