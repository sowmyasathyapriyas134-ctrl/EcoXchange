"use strict";

const { calculateEcoPoints } = require("../src/utils/calculateEcoPoints");
const { getAllowedOrigins, isOriginAllowed } = require("../src/config/cors");
const { validateEnv } = require("../src/config/env");
const { errorMiddleware } = require("../src/middleware/errorMiddleware");
const {
  verifySignatureHmac,
  verifyPayment,
  verifyWebhookSignature,
  createRazorpayOrder,
} = require("../src/services/paymentService");
const { canManageRole } = require("../src/utils/canManageRole");
const crypto = require("crypto");

describe("Backend Unit Tests", () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
  });

  describe("calculateEcoPoints", () => {
    it("calculates correct points for all supported waste types", () => {
      expect(calculateEcoPoints("plastic", 2)).toBe(20);
      expect(calculateEcoPoints("paper", 3)).toBe(15);
      expect(calculateEcoPoints("metal", 2)).toBe(30);
      expect(calculateEcoPoints("glass", 2.5)).toBe(20);
      expect(calculateEcoPoints("organic", 5)).toBe(20);
      expect(calculateEcoPoints("ewaste", 1)).toBe(20);
    });

    it("returns 0 for unknown type, negative weight, NaN, or Infinity", () => {
      expect(calculateEcoPoints("unknown", 5)).toBe(0);
      expect(calculateEcoPoints("plastic", -2)).toBe(0);
      expect(calculateEcoPoints("plastic", NaN)).toBe(0);
      expect(calculateEcoPoints("plastic", Infinity)).toBe(0);
      expect(calculateEcoPoints("plastic", "abc")).toBe(0);
    });
  });

  describe("canManageRole", () => {
    it("allows admin to manage lower roles", () => {
      expect(canManageRole("admin", "supervisor")).toBe(true);
      expect(canManageRole("admin", "member")).toBe(true);
      expect(canManageRole("admin", "trial_member")).toBe(true);
    });

    it("prevents citizen from managing privileged roles", () => {
      expect(canManageRole("citizen", "admin")).toBe(false);
      expect(canManageRole("citizen", "supervisor")).toBe(false);
    });
  });

  describe("CORS config", () => {
    it("restricts origins in production to configured values without wildcards", () => {
      process.env.NODE_ENV = "production";
      process.env.CLIENT_URL = "https://eco.example.com";
      process.env.ALLOWED_ORIGINS = "https://admin.example.com, https://app.example.com/";
      const origins = getAllowedOrigins();
      expect(origins).toContain("https://eco.example.com");
      expect(origins).toContain("https://admin.example.com");
      expect(origins).toContain("https://app.example.com");
      expect(origins).not.toContain("*");
      expect(origins).not.toContain("http://localhost:5173");
      expect(isOriginAllowed("https://evil.example.com")).toBe(false);
      expect(isOriginAllowed("https://app.example.com")).toBe(true);
      expect(isOriginAllowed(undefined)).toBe(true);
    });

    it("includes localhost dev origins outside production", () => {
      process.env.NODE_ENV = "development";
      expect(isOriginAllowed("http://localhost:5173")).toBe(true);
      expect(isOriginAllowed("http://localhost:3000")).toBe(true);
    });
  });

  describe("validateEnv", () => {
    it("passes in production without FIREBASE_* keys", () => {
      process.env.NODE_ENV = "production";
      process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/test";
      process.env.JWT_SECRET = "strong_secret";
      process.env.QR_SECRET = "strong_qr_secret";
      process.env.CLIENT_URL = "https://eco.example.com";
      process.env.RAZORPAY_KEY_ID = "rzp_live_123";
      process.env.RAZORPAY_KEY_SECRET = "rzp_sec";
      process.env.CLOUDINARY_CLOUD_NAME = "cloud";
      process.env.CLOUDINARY_API_KEY = "key";
      process.env.CLOUDINARY_API_SECRET = "sec";
      delete process.env.FIREBASE_PROJECT_ID;
      expect(() => validateEnv()).not.toThrow();
    });

    it("throws when QR_SECRET is missing", () => {
      delete process.env.QR_SECRET;
      expect(() => validateEnv()).toThrow(/QR_SECRET/);
    });

    it("throws when MONGODB_URI or JWT_SECRET is missing", () => {
      delete process.env.MONGODB_URI;
      expect(() => validateEnv()).toThrow(/MONGODB_URI/);
      process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/test";
      delete process.env.JWT_SECRET;
      expect(() => validateEnv()).toThrow(/JWT_SECRET/);
    });
  });

  describe("errorMiddleware", () => {
    it("uses err.statusCode when present and hides stack outside development", () => {
      process.env.NODE_ENV = "production";
      const err = new Error("Service unavailable");
      err.statusCode = 503;
      const res = {
        statusCode: 200,
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      };
      errorMiddleware(err, {}, res, () => {});
      expect(res.status).toHaveBeenCalledWith(503);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Service unavailable",
        stack: undefined,
      });
    });

    it("defaults to 500 when no statusCode is set", () => {
      process.env.NODE_ENV = "development";
      const res = {
        statusCode: 200,
        status: jest.fn().mockReturnThis(),
        json: jest.fn(),
      };
      errorMiddleware(new Error("Boom"), {}, res, () => {});
      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json.mock.calls[0][0].stack).toBeDefined();
    });
  });

  describe("paymentService", () => {
    it("verifies HMAC signatures in timing-safe manner", () => {
      const payload = "ord_123|pay_456";
      const sig = crypto.createHmac("sha256", "sec").update(payload).digest("hex");
      expect(verifySignatureHmac(payload, sig, "sec")).toBe(true);
      expect(verifySignatureHmac("ord_123|pay_999", sig, "sec")).toBe(false);
      expect(verifySignatureHmac(payload, "short", "sec")).toBe(false);
      expect(verifySignatureHmac(payload, sig, "")).toBe(false);
    });

    it("verifyPayment returns false if secret or args are missing", async () => {
      delete process.env.RAZORPAY_KEY_SECRET;
      expect(await verifyPayment("sig", "ord", "pay")).toBe(false);
      process.env.RAZORPAY_KEY_SECRET = "sec";
      expect(await verifyPayment("", "ord", "pay")).toBe(false);
    });

    it("verifyWebhookSignature fails closed without RAZORPAY_WEBHOOK_SECRET", () => {
      delete process.env.RAZORPAY_WEBHOOK_SECRET;
      const raw = Buffer.from('{"event":"payment.captured"}');
      const sig = crypto.createHmac("sha256", "any").update(raw).digest("hex");
      expect(verifyWebhookSignature(raw, sig)).toBe(false);
    });

    it("createRazorpayOrder throws 503 in production when unconfigured", async () => {
      process.env.NODE_ENV = "production";
      delete process.env.RAZORPAY_KEY_ID;
      await expect(createRazorpayOrder(300, "rcpt_1")).rejects.toMatchObject({
        statusCode: 503,
      });
    });

    it("createRazorpayOrder returns null (demo fallback) outside production", async () => {
      process.env.NODE_ENV = "test";
      delete process.env.RAZORPAY_KEY_ID;
      expect(await createRazorpayOrder(300, "rcpt_1")).toBeNull();
    });
  });
});
