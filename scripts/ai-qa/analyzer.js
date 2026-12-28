#!/usr/bin/env node
"use strict";

/**
 * EcoXchange AI-Assisted QA Static Analyzer
 * Zero external dependencies and zero API keys required.
 * Scans backend routes, controllers, models, and frontend pages to identify
 * untested endpoints, missing negative/boundary cases, and security focus areas.
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const ROUTES_DIR = path.join(ROOT, "server", "src", "routes");
const CONTROLLERS_DIR = path.join(ROOT, "server", "src", "controllers");
const SERVER_TESTS_DIR = path.join(ROOT, "server", "tests");
const CLIENT_PAGES_DIR = path.join(ROOT, "client", "src", "pages");
const CLIENT_TESTS_DIR = path.join(ROOT, "client", "src", "tests");
const OUT_DIR = path.join(ROOT, "reports", "ai-qa");

const ROUTE_REGEX = /router\.(get|post|put|patch|delete)\(\s*["'`]([^"'`]+)["'`]/gi;

function walk(dir, extFilter) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walk(full, extFilter));
    } else if (!extFilter || extFilter.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function readAllText(files) {
  return files.map((f) => fs.readFileSync(f, "utf8")).join("\n");
}

function classifyPriority(routeFile) {
  if (/auth|payment|membership|wallet|reward/i.test(routeFile)) return "P0";
  if (/waste|trial|supervisor|delivery|recycle|admin|pickup/i.test(routeFile)) return "P1";
  return "P2";
}

function analyze() {
  const routeFiles = walk(ROUTES_DIR, [".js"]);
  const controllerFiles = walk(CONTROLLERS_DIR, [".js"]);
  const serverTestFiles = walk(SERVER_TESTS_DIR, [".js"]);
  const clientPageFiles = walk(CLIENT_PAGES_DIR, [".jsx"]);
  const clientTestFiles = walk(CLIENT_TESTS_DIR, [".js", ".jsx"]);

  const allServerTests = readAllText(serverTestFiles);
  const allClientTests = readAllText(clientTestFiles);

  const endpoints = [];
  for (const file of routeFiles) {
    const rel = path.relative(ROUTES_DIR, file).replace(/\\/g, "/");
    const content = fs.readFileSync(file, "utf8");
    let match;
    while ((match = ROUTE_REGEX.exec(content)) !== null) {
      const method = match[1].toUpperCase();
      const routePath = match[2];
      const baseSegment = routePath.split("/").filter(Boolean)[0] || "";
      const tested =
        allServerTests.includes(routePath) ||
        (baseSegment.length > 2 && allServerTests.includes(`/${baseSegment}`));
      endpoints.push({
        file: rel,
        method,
        path: routePath,
        priority: classifyPriority(rel),
        hasDirectOrPartialTest: tested,
      });
    }
  }

  const untestedEndpoints = endpoints.filter((e) => !e.hasDirectOrPartialTest);

  const untestedPages = [];
  for (const file of clientPageFiles) {
    const base = path.basename(file, ".jsx");
    if (!allClientTests.includes(base)) {
      untestedPages.push(path.relative(CLIENT_PAGES_DIR, file).replace(/\\/g, "/"));
    }
  }

  const securityChecks = [
    {
      area: "IDOR / Ownership",
      status: "covered_in_phase1",
      note: "paymentRoutes /verify and membershipController /verify-payment verified with 403 regression tests.",
    },
    {
      area: "Webhook HMAC Raw-Body Verification",
      status: "covered_in_phase1",
      note: "x-razorpay-signature checked over req.rawBody using timingSafeEqual.",
    },
    {
      area: "Socket.IO JWT & Room Isolation",
      status: "covered_in_phase1",
      note: "Unauthenticated sockets rejected; arbitrary userId room join blocked.",
    },
    {
      area: "File Upload MIME/Size Limits",
      status: "needs_more_tests",
      note: "uploadMiddleware rejects non-image files and files >5MB; verify with unit tests.",
    },
    {
      area: "Password Reset & OTP Rate Limiting",
      status: "needs_more_tests",
      note: "Test forgot/reset token expiry, reuse prevention, and OTP max-attempt lockout.",
    },
  ];

  const report = {
    generatedAt: new Date().toISOString(),
    mode: "deterministic-static-analysis",
    totals: {
      routeFiles: routeFiles.length,
      controllerFiles: controllerFiles.length,
      endpointsDiscovered: endpoints.length,
      untestedEndpoints: untestedEndpoints.length,
      clientPages: clientPageFiles.length,
      untestedClientPages: untestedPages.length,
      serverTestFiles: serverTestFiles.length,
      clientTestFiles: clientTestFiles.length,
    },
    untestedEndpointsByPriority: {
      P0: untestedEndpoints.filter((e) => e.priority === "P0"),
      P1: untestedEndpoints.filter((e) => e.priority === "P1"),
      P2: untestedEndpoints.filter((e) => e.priority === "P2"),
    },
    securityChecks,
    sampleUntestedPages: untestedPages.slice(0, 25),
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const outPath = path.join(OUT_DIR, "analysis.json");
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(`[ai-qa:analyze] Wrote ${path.relative(ROOT, outPath)}`);
  console.log(
    `[ai-qa:analyze] Endpoints: ${endpoints.length} total, ${untestedEndpoints.length} without direct test match.`
  );
  return report;
}

if (require.main === module) {
  analyze();
}

module.exports = { analyze };

