const express = require("express");
const mongoose = require("mongoose");

const router = express.Router();

const READY_STATE_LABELS = {
  0: "disconnected",
  1: "connected",
  2: "connecting",
  3: "disconnecting",
};

/**
 * Lightweight root health endpoint (unauthenticated).
 */
router.get("/health", (req, res) => {
  return res.status(200).json({
    status: "ok",
    timestamp: new Date().toISOString(),
  });
});

/**
 * Lightweight liveness probe (process is up and responding).
 */
router.get("/api/health/live", (req, res) => {
  return res.status(200).json({
    success: true,
    status: "alive",
    uptime: Math.round(process.uptime()),
  });
});

/**
 * Database-aware readiness health check.
 * Returns 200 when MongoDB is connected, 503 otherwise.
 */
router.get("/api/health", (req, res) => {
  const readyState = mongoose.connection.readyState;
  const dbStatus = READY_STATE_LABELS[readyState] || "unknown";
  const isReady = readyState === 1;

  return res.status(isReady ? 200 : 503).json({
    success: isReady,
    status: isReady ? "ok" : "degraded",
    message: isReady ? "EcoXchange API is running" : "Database not connected",
    db: dbStatus,
    uptime: Math.round(process.uptime()),
  });
});

module.exports = { healthRouter: router };
