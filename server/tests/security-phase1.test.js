"use strict";

const { describe, it, before, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

// Set deterministic test environment before requiring app modules
process.env.NODE_ENV = "test";
process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/ecoxchange_test_unused";
process.env.JWT_SECRET = "test_jwt_secret_for_phase1_regression";
process.env.QR_SECRET = "test_qr_secret_for_phase1_regression";
process.env.RAZORPAY_KEY_SECRET = "test_razorpay_key_secret";
process.env.RAZORPAY_WEBHOOK_SECRET = "test_razorpay_webhook_secret";
process.env.CLIENT_URL = "https://app.ecoxchange.example";
delete process.env.RAZORPAY_KEY_ID;
delete process.env.FIREBASE_PROJECT_ID;
delete process.env.FIREBASE_CLIENT_EMAIL;
delete process.env.FIREBASE_PRIVATE_KEY;

const { app } = require("../src/app");
const { validateEnv } = require("../src/config/env");
const { getAllowedOrigins, isOriginAllowed } = require("../src/config/cors");
const { initSocket } = require("../src/config/socket");
const {
  verifySignatureHmac,
  verifyPayment,
  verifyWebhookSignature,
  createRazorpayOrder,
} = require("../src/services/paymentService");
const { User } = require("../src/models/User");
const { Order } = require("../src/models/Order");
const { MembershipPurchase } = require("../src/models/MembershipPurchase");
const { ProcessedWebhook } = require("../src/models/ProcessedWebhook");
const { Product } = require("../src/models/Product");
const { Cart } = require("../src/models/Cart");
const { TransactionLedger } = require("../src/models/TransactionLedger");
const { Notification } = require("../src/models/Notification");
const { AuditLog } = require("../src/models/AuditLog");

function sign(payload, secret) {
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

function httpRequest(port, { method = "GET", path = "/", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port, method, path, headers },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          let json = null;
          try {
            json = JSON.parse(data);
          } catch (_e) {
            json = null;
          }
          resolve({ status: res.statusCode, headers: res.headers, text: data, json });
        });
      }
    );
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

function makeJwt(id, role = "citizen", model = "User") {
  return jwt.sign({ id, role, model }, process.env.JWT_SECRET, { expiresIn: "1h" });
}

describe("Phase 1 Security & Container-Readiness Regression Tests", () => {
  let server;
  let io;
  let port;
  const origEnv = { ...process.env };
  const restores = [];

  function stub(obj, key, fn) {
    const orig = obj[key];
    obj[key] = fn;
    restores.push(() => {
      obj[key] = orig;
    });
  }

  before(async () => {
    server = http.createServer(app);
    io = initSocket(server);
    app.set("io", io);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = server.address().port;
  });

  after(async () => {
    if (io) await new Promise((resolve) => io.close(() => resolve()));
    if (server) await new Promise((resolve) => server.close(() => resolve()));
  });

  afterEach(() => {
    while (restores.length) restores.pop()();
    process.env.NODE_ENV = origEnv.NODE_ENV;
    process.env.RAZORPAY_KEY_ID = origEnv.RAZORPAY_KEY_ID;
    process.env.RAZORPAY_KEY_SECRET = origEnv.RAZORPAY_KEY_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = origEnv.RAZORPAY_WEBHOOK_SECRET;
    process.env.CLIENT_URL = origEnv.CLIENT_URL;
    process.env.ALLOWED_ORIGINS = origEnv.ALLOWED_ORIGINS;
    if (!origEnv.RAZORPAY_KEY_ID) delete process.env.RAZORPAY_KEY_ID;
    if (!origEnv.ALLOWED_ORIGINS) delete process.env.ALLOWED_ORIGINS;
    process.env.CLOUDINARY_CLOUD_NAME = origEnv.CLOUDINARY_CLOUD_NAME;
    process.env.CLOUDINARY_API_KEY = origEnv.CLOUDINARY_API_KEY;
    process.env.CLOUDINARY_API_SECRET = origEnv.CLOUDINARY_API_SECRET;
    if (!origEnv.CLOUDINARY_CLOUD_NAME) delete process.env.CLOUDINARY_CLOUD_NAME;
    if (!origEnv.CLOUDINARY_API_KEY) delete process.env.CLOUDINARY_API_KEY;
    if (!origEnv.CLOUDINARY_API_SECRET) delete process.env.CLOUDINARY_API_SECRET;
    delete process.env.FIREBASE_PROJECT_ID;
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;
  });

  // ── 1. Health & Readiness ──────────────────────────────────────────────────
  it("GET /health returns 200 ok with ISO timestamp", async () => {
    const res = await httpRequest(port, { path: "/health" });
    assert.equal(res.status, 200);
    assert.equal(res.json.status, "ok");
    assert.equal(typeof res.json.timestamp, "string");
    assert.ok(!Number.isNaN(Date.parse(res.json.timestamp)));
  });

  it("GET /api/health/live returns 200 alive regardless of DB state", async () => {
    const res = await httpRequest(port, { path: "/api/health/live" });
    assert.equal(res.status, 200);
    assert.equal(res.json.success, true);
    assert.equal(res.json.status, "alive");
  });

  it("GET /api/health returns 503 when MongoDB is disconnected", async () => {
    assert.notEqual(mongoose.connection.readyState, 1);
    const res = await httpRequest(port, { path: "/api/health" });
    assert.equal(res.status, 503);
    assert.equal(res.json.success, false);
    assert.equal(res.json.status, "degraded");
    assert.equal(res.json.db, "disconnected");
  });

  // ── 2. Environment validation (Firebase optional, QR_SECRET required) ─────
  it("validateEnv allows missing FIREBASE_* in production", () => {
    process.env.NODE_ENV = "production";
    process.env.RAZORPAY_KEY_ID = "rzp_live_test";
    process.env.RAZORPAY_KEY_SECRET = "secret";
    process.env.CLOUDINARY_CLOUD_NAME = "cloud";
    process.env.CLOUDINARY_API_KEY = "key";
    process.env.CLOUDINARY_API_SECRET = "secret";
    assert.doesNotThrow(() => validateEnv());
  });

  it("validateEnv fails when QR_SECRET is missing", () => {
    const prev = process.env.QR_SECRET;
    delete process.env.QR_SECRET;
    try {
      assert.throws(() => validateEnv(), /QR_SECRET/);
    } finally {
      process.env.QR_SECRET = prev;
    }
  });

  // ── 3. CORS configuration ──────────────────────────────────────────────────
  it("CORS disallows wildcard/unknown origins and parses comma-separated lists", () => {
    process.env.NODE_ENV = "production";
    process.env.CLIENT_URL = "https://eco.example.com";
    process.env.ALLOWED_ORIGINS = "https://admin.example.com, https://preview.example.com/";
    const allowed = getAllowedOrigins();
    assert.ok(allowed.includes("https://eco.example.com"));
    assert.ok(allowed.includes("https://admin.example.com"));
    assert.ok(allowed.includes("https://preview.example.com"));
    assert.ok(!allowed.includes("*"));
    assert.ok(!allowed.includes("http://localhost:5173"));
    assert.equal(isOriginAllowed("https://evil.example.com"), false);
    assert.equal(isOriginAllowed("https://eco.example.com"), true);
  });

  // ── 4. Razorpay HMAC & Webhook Raw-Body Verification ──────────────────────
  it("verifySignatureHmac rejects wrong length, missing secret, and tampered payloads", () => {
    const goodSig = sign("order_1|pay_1", "sec");
    assert.equal(verifySignatureHmac("order_1|pay_1", goodSig, "sec"), true);
    assert.equal(verifySignatureHmac("order_1|pay_1", "short", "sec"), false);
    assert.equal(verifySignatureHmac("order_1|pay_2", goodSig, "sec"), false);
    assert.equal(verifySignatureHmac("order_1|pay_1", goodSig, ""), false);
  });

  it("verifyWebhookSignature fails closed when RAZORPAY_WEBHOOK_SECRET is unset", () => {
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    const raw = Buffer.from(JSON.stringify({ event_id: "evt_1" }));
    assert.equal(verifyWebhookSignature(raw, sign(raw, "any_secret")), false);
  });

  it("POST /api/payments/webhook rejects missing x-razorpay-signature", async () => {
    const body = JSON.stringify({
      razorpay_order_id: "order_1",
      razorpay_payment_id: "pay_1",
      event_id: "evt_missing_sig",
    });
    const res = await httpRequest(port, {
      method: "POST",
      path: "/api/payments/webhook",
      headers: { "Content-Type": "application/json" },
      body,
    });
    assert.equal(res.status, 400);
  });

  it("POST /api/payments/webhook rejects invalid signature before writing ProcessedWebhook", async () => {
    let webhookWritten = false;
    stub(ProcessedWebhook, "create", async () => {
      webhookWritten = true;
    });
    const body = JSON.stringify({
      razorpay_order_id: "order_1",
      razorpay_payment_id: "pay_1",
      razorpay_signature: sign("order_1|pay_1", process.env.RAZORPAY_KEY_SECRET), // body sig must NOT bypass header check
      event_id: "evt_forged",
    });
    const res = await httpRequest(port, {
      method: "POST",
      path: "/api/payments/webhook",
      headers: {
        "Content-Type": "application/json",
        "x-razorpay-signature": "bad_signature_value",
      },
      body,
    });
    assert.equal(res.status, 401);
    assert.equal(webhookWritten, false);
  });

  it("POST /api/payments/webhook accepts valid raw-body HMAC signature", async () => {
    const savedOrder = {
      _id: "507f1f77bcf86cd799439099",
      user: "507f1f77bcf86cd799439011",
      total: 450,
      items: [],
      paymentStatus: "unpaid",
      async save() {
        return this;
      },
    };
    let processedCreated = false;
    let ledgerAmount = null;
    stub(ProcessedWebhook, "findOne", async () => null);
    stub(ProcessedWebhook, "create", async () => {
      processedCreated = true;
    });
    stub(Order, "findOne", async () => savedOrder);
    stub(Product, "findById", async () => null);
    stub(TransactionLedger, "create", async (doc) => {
      ledgerAmount = doc.amount;
      return doc;
    });
    stub(Notification, "create", async (doc) => doc);
    stub(AuditLog, "create", async (doc) => doc);

    // Note extra whitespace to prove verification uses raw body bytes, not re-serialized JSON
    const rawBody = '{ "event_id": "evt_ok_1",  "payload": { "payment": { "entity": { "order_id": "order_ok", "id": "pay_ok" } } } }';
    const sig = sign(rawBody, process.env.RAZORPAY_WEBHOOK_SECRET);

    const res = await httpRequest(port, {
      method: "POST",
      path: "/api/payments/webhook",
      headers: {
        "Content-Type": "application/json",
        "x-razorpay-signature": sig,
        "x-razorpay-event-id": "evt_ok_1",
      },
      body: rawBody,
    });
    assert.equal(res.status, 200);
    assert.equal(savedOrder.paymentStatus, "paid");
    assert.equal(processedCreated, true);
    assert.equal(ledgerAmount, 450);
  });

  // ── 5. Payment & Membership IDOR Protection ───────────────────────────────
  it("POST /api/payments/verify returns 403 when caller does not own order", async () => {
    const attackerId = "507f1f77bcf86cd799439022";
    const victimId = "507f1f77bcf86cd799439011";
    const orderId = "order_victim_1";
    const paymentId = "pay_victim_1";
    const validSig = sign(`${orderId}|${paymentId}`, process.env.RAZORPAY_KEY_SECRET);

    stub(User, "findById", () => ({
      select: async () => ({ _id: attackerId, role: "citizen", isSuspended: false }),
    }));
    stub(Order, "findOne", async () => ({
      _id: "507f1f77bcf86cd799439055",
      user: victimId,
      paymentStatus: "unpaid",
      total: 500,
      items: [],
    }));

    const token = makeJwt(attackerId, "citizen", "User");
    const res = await httpRequest(port, {
      method: "POST",
      path: "/api/payments/verify",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        razorpay_order_id: orderId,
        razorpay_payment_id: paymentId,
        razorpay_signature: validSig,
      }),
    });
    assert.equal(res.status, 403);
  });

  it("POST /api/membership/verify-payment returns 403 for non-owner without mutating status", async () => {
    const attackerId = "507f1f77bcf86cd799439022";
    const victimId = "507f1f77bcf86cd799439011";
    let mutated = false;

    stub(User, "findById", (id) => {
      if (String(id) === attackerId) {
        return { select: async () => ({ _id: attackerId, role: "citizen", isSuspended: false }) };
      }
      return null;
    });
    stub(MembershipPurchase, "findById", async () => ({
      _id: "507f1f77bcf86cd799439066",
      user: victimId,
      razorpayOrderId: "ord_victim",
      paymentStatus: "pending",
      async save() {
        mutated = true;
      },
    }));

    const token = makeJwt(attackerId, "citizen", "User");
    const res = await httpRequest(port, {
      method: "POST",
      path: "/api/membership/verify-payment",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        purchaseId: "507f1f77bcf86cd799439066",
        razorpayOrderId: "ord_victim",
        razorpayPaymentId: "pay_bad",
        razorpaySignature: "invalid_sig",
      }),
    });
    assert.equal(res.status, 403);
    assert.equal(mutated, false);
  });

  // ── 6. Demo Order Fallback Disabled in Production ─────────────────────────
  it("createRazorpayOrder throws 503 in production when Razorpay is unconfigured", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.RAZORPAY_KEY_ID;
    await assert.rejects(
      () => createRazorpayOrder(300, "rcpt_prod_test"),
      (err) => err.statusCode === 503
    );
  });

  it("POST /api/payments/create-order returns 503 in production without Razorpay keys", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.RAZORPAY_KEY_ID;
    const userId = "507f1f77bcf86cd799439011";
    stub(User, "findById", () => ({
      select: async () => ({ _id: userId, role: "citizen", isSuspended: false }),
    }));

    const res = await httpRequest(port, {
      method: "POST",
      path: "/api/payments/create-order",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${makeJwt(userId)}`,
      },
      body: JSON.stringify({ amount: 250 }),
    });
    assert.equal(res.status, 503);
  });

  it("POST /api/membership/create-order returns 503 in production without Razorpay keys", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.RAZORPAY_KEY_ID;
    const userId = "507f1f77bcf86cd799439011";
    const userDoc = {
      _id: userId,
      role: "citizen",
      membershipStatus: "trial",
      streak: 5,
      isSuspended: false,
      membershipEligibility: { isEligible: true },
    };
    stub(User, "findById", () => {
      const p = Promise.resolve(userDoc);
      p.select = async () => userDoc;
      return p;
    });

    const res = await httpRequest(port, {
      method: "POST",
      path: "/api/membership/create-order",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${makeJwt(userId)}`,
      },
      body: JSON.stringify({ binSize: "medium" }),
    });
    assert.equal(res.status, 503);
  });

  // ── 7. Socket.IO JWT Authentication & Room Isolation ──────────────────────
  it("Socket.IO rejects unauthenticated connections and blocks joining other users' rooms", async () => {
    const { io: ioClient } = await import("socket.io-client");
    const url = `http://127.0.0.1:${port}`;

    // 7a. Unauthenticated connection must fail
    await new Promise((resolve, reject) => {
      const s = ioClient(url, { transports: ["websocket"], reconnection: false });
      s.on("connect", () => {
        s.close();
        reject(new Error("Unauthenticated socket should not connect"));
      });
      s.on("connect_error", (err) => {
        s.close();
        try {
          assert.match(err.message, /Missing token/i);
          resolve();
        } catch (e) {
          reject(e);
        }
      });
    });

    // 7b. Authenticated socket cannot join another user's room
    const userId = "507f1f77bcf86cd799439011";
    const victimId = "507f1f77bcf86cd799439099";
    stub(User, "findById", () => ({
      select: async () => ({ _id: userId, role: "citizen", isSuspended: false }),
    }));

    const token = makeJwt(userId, "citizen", "User");
    await new Promise((resolve, reject) => {
      const s = ioClient(url, {
        auth: { token },
        transports: ["websocket"],
        reconnection: false,
      });
      s.on("connect_error", (err) => {
        s.close();
        reject(err);
      });
      s.on("error", (payload) => {
        try {
          assert.match(payload.message, /Forbidden/i);
          s.close();
          resolve();
        } catch (e) {
          s.close();
          reject(e);
        }
      });
      s.on("connect", () => {
        s.emit("join", victimId);
      });
    });
  });

  // ── 8. verifyPayment rejects missing RAZORPAY_KEY_SECRET ──────────────────
  it("verifyPayment returns false when RAZORPAY_KEY_SECRET is missing", async () => {
    delete process.env.RAZORPAY_KEY_SECRET;
    const ok = await verifyPayment("anything", "ord_1", "pay_1");
    assert.equal(ok, false);
  });
});

