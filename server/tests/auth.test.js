"use strict";

const request = require("supertest");
const jwt = require("jsonwebtoken");
const { connectTestDB, clearTestDB, closeTestDB } = require("./helpers/db");
const { app } = require("../src/app");
const { User } = require("../src/models/User");
const { Wallet } = require("../src/models/Wallet");
const { Otp } = require("../src/models/Otp");

const STRONG_PASSWORD = "Password@123";

describe("Auth & Health Integration Tests", () => {
  beforeAll(async () => {
    await connectTestDB();
  });

  afterEach(async () => {
    await clearTestDB();
  });

  afterAll(async () => {
    await closeTestDB();
  });

  describe("Health endpoints", () => {
    it("GET /api/health returns 200 and db: connected", async () => {
      const res = await request(app).get("/api/health");
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.db).toBe("connected");
    });

    it("GET /api/health/live returns 200 alive", async () => {
      const res = await request(app).get("/api/health/live");
      expect(res.status).toBe(200);
      expect(res.body.status).toBe("alive");
    });
  });

  describe("POST /api/auth/register", () => {
    it("registers a citizen, forces trial status, and auto-creates wallet", async () => {
      const res = await request(app).post("/api/auth/register").send({
        fullName: "Test Citizen",
        email: "citizen@example.com",
        password: STRONG_PASSWORD,
        phoneNumber: "9876543210",
        role: "admin", // must be ignored
      });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.token).toBeDefined();
      expect(res.body.data.role).toBe("citizen");
      expect(res.body.data.membershipStatus).toBe("trial");
      expect(res.body.data.password).toBeUndefined();

      const wallet = await Wallet.findOne({ ownerId: res.body.data._id });
      expect(wallet).not.toBeNull();
    });

    it("rejects missing required fields", async () => {
      const res = await request(app).post("/api/auth/register").send({
        email: "missing@example.com",
      });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it("rejects weak password", async () => {
      const res = await request(app).post("/api/auth/register").send({
        fullName: "Weak Pass",
        email: "weak@example.com",
        password: "simple",
        phoneNumber: "9876543211",
      });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Password must be/i);
    });

    it("rejects duplicate email registration", async () => {
      const payload = {
        fullName: "Dup User",
        email: "dup@example.com",
        password: STRONG_PASSWORD,
        phoneNumber: "9876543212",
      };
      await request(app).post("/api/auth/register").send(payload);
      const res = await request(app).post("/api/auth/register").send({
        ...payload,
        phoneNumber: "9876543213",
      });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Email already registered/i);
    });
  });

  describe("POST /api/auth/login & GET /api/auth/me", () => {
    it("logs in with valid credentials and fetches /api/auth/me", async () => {
      await request(app).post("/api/auth/register").send({
        fullName: "Login User",
        email: "login@example.com",
        password: STRONG_PASSWORD,
        phoneNumber: "9876543220",
      });

      const loginRes = await request(app).post("/api/auth/login").send({
        email: "login@example.com",
        password: STRONG_PASSWORD,
      });
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.token).toBeDefined();

      const meRes = await request(app)
        .get("/api/auth/me")
        .set("Authorization", `Bearer ${loginRes.body.token}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.success).toBe(true);
    });

    it("rejects invalid password", async () => {
      await request(app).post("/api/auth/register").send({
        fullName: "Bad Pass User",
        email: "badpass@example.com",
        password: STRONG_PASSWORD,
        phoneNumber: "9876543221",
      });
      const res = await request(app).post("/api/auth/login").send({
        email: "badpass@example.com",
        password: "WrongPassword@1",
      });
      expect(res.status).toBe(401);
    });

    it("rejects missing, invalid, and expired JWT tokens", async () => {
      expect((await request(app).get("/api/auth/me")).status).toBe(401);
      expect(
        (await request(app).get("/api/auth/me").set("Authorization", "Bearer bad.token.here")).status
      ).toBe(401);

      const expired = jwt.sign(
        { id: "507f1f77bcf86cd799439011", role: "citizen", model: "User" },
        process.env.JWT_SECRET,
        { expiresIn: -10 }
      );
      expect(
        (await request(app).get("/api/auth/me").set("Authorization", `Bearer ${expired}`)).status
      ).toBe(401);
    });

    it("blocks suspended user from accessing protected routes", async () => {
      const reg = await request(app).post("/api/auth/register").send({
        fullName: "Susp User",
        email: "susp@example.com",
        password: STRONG_PASSWORD,
        phoneNumber: "9876543222",
      });
      await User.findByIdAndUpdate(reg.body.data._id, { isSuspended: true });
      const res = await request(app)
        .get("/api/auth/me")
        .set("Authorization", `Bearer ${reg.body.token}`);
      expect(res.status).toBe(403);
    });
  });

  describe("OTP Login flow", () => {
    it("rejects OTP request for unregistered phone", async () => {
      const res = await request(app)
        .post("/api/auth/send-otp")
        .send({ phoneNumber: "9999999999" });
      expect(res.status).toBe(404);
    });

    it("sends and verifies OTP for registered user", async () => {
      await request(app).post("/api/auth/register").send({
        fullName: "Otp User",
        email: "otp@example.com",
        password: STRONG_PASSWORD,
        phoneNumber: "9876543230",
      });

      const sendRes = await request(app)
        .post("/api/auth/send-otp")
        .send({ phoneNumber: "9876543230" });
      expect(sendRes.status).toBe(200);

      const otpDoc = await Otp.findOne({ phoneNumber: "+919876543230" });
      expect(otpDoc).not.toBeNull();

      const badVerify = await request(app)
        .post("/api/auth/verify-otp")
        .send({ phoneNumber: "9876543230", otp: "000000" });
      expect(badVerify.status).toBe(400);

      const okVerify = await request(app)
        .post("/api/auth/verify-otp")
        .send({ phoneNumber: "9876543230", otp: otpDoc.otp });
      expect(okVerify.status).toBe(200);
      expect(okVerify.body.token).toBeDefined();
    });
  });

  describe("404 handling", () => {
    it("returns 404 JSON for unknown routes", async () => {
      const res = await request(app).get("/api/does-not-exist");
      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    });
  });
});

