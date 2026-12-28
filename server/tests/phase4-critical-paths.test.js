"use strict";

const request = require("supertest");
const crypto = require("crypto");
const multer = require("multer");
const { connectTestDB, clearTestDB, closeTestDB } = require("./helpers/db");
const { app } = require("../src/app");
const { generateToken } = require("../src/utils/generateToken");
const { handleUploadError } = require("../src/middleware/uploadMiddleware");
const { User } = require("../src/models/User");
const { Admin } = require("../src/models/Admin");
const { MembershipPurchase } = require("../src/models/MembershipPurchase");
const { Reward } = require("../src/models/Reward");
const { Product } = require("../src/models/Product");
const { Order } = require("../src/models/Order");
const { Recycler } = require("../src/models/Recycler");
const { UserToolkit } = require("../src/models/UserToolkit");
const { UserQRCode } = require("../src/models/UserQRCode");

const PW = "Password@123";

describe("Phase 4 Reviewed P0/P1 Critical-Path Tests", () => {
  beforeAll(async () => {
    await connectTestDB();
  });

  afterEach(async () => {
    await clearTestDB();
  });

  afterAll(async () => {
    await closeTestDB();
  });

  describe("uploadMiddleware.handleUploadError", () => {
    it("returns 400 with clean message for LIMIT_FILE_SIZE", () => {
      const err = new multer.MulterError("LIMIT_FILE_SIZE");
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
      handleUploadError(err, {}, res, () => {});
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ success: false, message: expect.stringMatching(/5 MB/i) })
      );
    });

    it("returns 400 for generic non-image upload error", () => {
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
      handleUploadError(new Error("Only image files are allowed"), {}, res, () => {});
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        message: "Only image files are allowed",
      });
    });

    it("calls next() when there is no error", () => {
      const next = jest.fn();
      handleUploadError(null, {}, {}, next);
      expect(next).toHaveBeenCalledTimes(1);
    });
  });

  describe("Membership upgrade lifecycle", () => {
    it("blocks ineligible trial user and validates binSize", async () => {
      const user = await User.create({
        fullName: "New Trial",
        email: "newtrial@example.com",
        password: PW,
        phoneNumber: "+919111111101",
        role: "citizen",
        membershipStatus: "trial",
        streak: 1,
      });
      const token = generateToken(user);

      expect(
        (await request(app).post("/api/membership/create-order").set("Authorization", `Bearer ${token}`).send({ binSize: "giant" })).status
      ).toBe(400);

      expect(
        (await request(app).post("/api/membership/create-order").set("Authorization", `Bearer ${token}`).send({ binSize: "medium" })).status
      ).toBe(400);
    });

    it("creates order, rejects mismatched orderId, and upgrades eligible user with toolkit + QR", async () => {
      const user = await User.create({
        fullName: "Eligible Trial",
        email: "eligible@example.com",
        password: PW,
        phoneNumber: "+919111111102",
        role: "citizen",
        membershipStatus: "trial",
        streak: 5,
      });
      const token = generateToken(user);

      const statusRes = await request(app)
        .get("/api/membership/status")
        .set("Authorization", `Bearer ${token}`);
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.data.isEligible).toBe(true);

      const orderRes = await request(app)
        .post("/api/membership/create-order")
        .set("Authorization", `Bearer ${token}`)
        .send({ binSize: "large" });
      expect(orderRes.status).toBe(200);
      const { orderId, purchaseId } = orderRes.body.data;

      // Mismatched orderId must fail with 400
      const mismatch = await request(app)
        .post("/api/membership/verify-payment")
        .set("Authorization", `Bearer ${token}`)
        .send({
          purchaseId,
          razorpayOrderId: "wrong_order",
          razorpayPaymentId: "pay_1",
          razorpaySignature: "sig_1",
        });
      expect(mismatch.status).toBe(400);

      // Valid signature upgrades user, allocates toolkit, and generates QR
      const validSig = crypto
        .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
        .update(`${orderId}|pay_valid_1`)
        .digest("hex");

      const verifyRes = await request(app)
        .post("/api/membership/verify-payment")
        .set("Authorization", `Bearer ${token}`)
        .send({
          purchaseId,
          razorpayOrderId: orderId,
          razorpayPaymentId: "pay_valid_1",
          razorpaySignature: validSig,
        });
      expect(verifyRes.status).toBe(200);

      const updatedUser = await User.findById(user._id);
      expect(updatedUser.membershipStatus).toBe("member");
      expect(await UserToolkit.findOne({ userId: user._id })).not.toBeNull();
      expect(await UserQRCode.findOne({ userId: user._id, active: true })).not.toBeNull();

      // Re-verifying already paid purchase returns 400
      const dup = await request(app)
        .post("/api/membership/verify-payment")
        .set("Authorization", `Bearer ${token}`)
        .send({
          purchaseId,
          razorpayOrderId: orderId,
          razorpayPaymentId: "pay_valid_1",
          razorpaySignature: validSig,
        });
      expect(dup.status).toBe(400);
    });
  });

  describe("Payment routes edge cases", () => {
    it("validates amount on /api/payments/create-order and returns demo order in test mode", async () => {
      const user = await User.create({
        fullName: "Pay User",
        email: "pay@example.com",
        password: PW,
        phoneNumber: "+919111111103",
        role: "citizen",
        membershipStatus: "member",
      });
      const token = generateToken(user);

      expect(
        (await request(app).post("/api/payments/create-order").set("Authorization", `Bearer ${token}`).send({ amount: -10 })).status
      ).toBe(400);

      const ok = await request(app)
        .post("/api/payments/create-order")
        .set("Authorization", `Bearer ${token}`)
        .send({ amount: 250 });
      expect(ok.status).toBe(200);
      expect(ok.body.data.amount).toBe(25000);
    });

    it("handles /api/payments/verify missing fields, invalid signature, and happy path", async () => {
      const user = await User.create({
        fullName: "Verify User",
        email: "verify@example.com",
        password: PW,
        phoneNumber: "+919111111104",
        role: "citizen",
        membershipStatus: "member",
      });
      const recycler = await Recycler.create({
        companyName: "R",
        email: "r@example.com",
        password: PW,
        phone: "+919111111105",
        role: "recycler",
      });
      const product = await Product.create({
        recycler: recycler._id,
        name: "Eco Bag",
        price: 100,
        stock: 3,
        quantityAvailable: 3,
        manufactureDate: new Date(),
        isApprovedByAdmin: true,
        status: "active",
        isActive: true,
      });
      const order = await Order.create({
        user: user._id,
        items: [{ product: product._id, quantity: 1, unitPrice: 100 }],
        subtotal: 100,
        total: 100,
        paymentStatus: "unpaid",
        razorpayOrderId: "ord_verify_ok",
      });
      const token = generateToken(user);

      expect(
        (await request(app).post("/api/payments/verify").set("Authorization", `Bearer ${token}`).send({})).status
      ).toBe(400);

      expect(
        (await request(app).post("/api/payments/verify").set("Authorization", `Bearer ${token}`).send({
          razorpay_order_id: "ord_verify_ok",
          razorpay_payment_id: "pay_ok",
          razorpay_signature: "bad_sig",
        })).status
      ).toBe(400);

      const sig = crypto
        .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
        .update("ord_verify_ok|pay_ok")
        .digest("hex");

      const ok = await request(app)
        .post("/api/payments/verify")
        .set("Authorization", `Bearer ${token}`)
        .send({
          razorpay_order_id: "ord_verify_ok",
          razorpay_payment_id: "pay_ok",
          razorpay_signature: sig,
        });
      expect(ok.status).toBe(200);
      expect((await Order.findById(order._id)).paymentStatus).toBe("paid");
      expect((await Product.findById(product._id)).stock).toBe(2);
    });
  });

  describe("Rewards CRUD & boundary cases", () => {
    it("validates reward creation and handles out-of-stock / insufficient points", async () => {
      const admin = await Admin.create({
        name: "A",
        email: "a@example.com",
        password: PW,
        phone: "+919111111106",
        role: "admin",
      });
      const user = await User.create({
        fullName: "Poor User",
        email: "poor@example.com",
        password: PW,
        phoneNumber: "+919111111107",
        role: "citizen",
        membershipStatus: "member",
        ecoPoints: 10,
      });
      const adminToken = generateToken(admin);
      const userToken = generateToken(user);

      // Missing required fields
      expect(
        (await request(app).post("/api/rewards").set("Authorization", `Bearer ${adminToken}`).send({})).status
      ).toBe(400);

      // Create reward with 0 stock
      const zeroStock = await Reward.create({
        title: "Sold Out",
        pointsRequired: 5,
        category: "gift",
        stock: 0,
      });
      expect(
        (await request(app).post(`/api/rewards/redeem/${zeroStock._id}`).set("Authorization", `Bearer ${userToken}`)).status
      ).toBe(400);

      // Create reward requiring more points than user has
      const pricey = await Reward.create({
        title: "Expensive",
        pointsRequired: 500,
        category: "coupon",
        stock: 5,
      });
      expect(
        (await request(app).post(`/api/rewards/redeem/${pricey._id}`).set("Authorization", `Bearer ${userToken}`)).status
      ).toBe(400);

      // Public endpoints
      expect((await request(app).get("/api/rewards")).status).toBe(200);
      expect((await request(app).get("/api/rewards/leaderboard")).status).toBe(200);
      expect((await request(app).get("/api/rewards/my-points").set("Authorization", `Bearer ${userToken}`)).status).toBe(200);
    });
  });

  describe("Auth logout & forgot password validation", () => {
    it("handles logout and forgot-password without leaking errors", async () => {
      const logoutRes = await request(app).post("/api/auth/logout");
      expect(logoutRes.status).toBe(200);

      const badForgot = await request(app).post("/api/auth/forgot-password").send({});
      expect(badForgot.status).toBe(400);
    });
  });
});

