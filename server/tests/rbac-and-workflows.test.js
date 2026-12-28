"use strict";

const request = require("supertest");
const crypto = require("crypto");
const { connectTestDB, clearTestDB, closeTestDB } = require("./helpers/db");
const { app } = require("../src/app");
const { generateToken } = require("../src/utils/generateToken");
const { User } = require("../src/models/User");
const { Supervisor } = require("../src/models/Supervisor");
const { DeliveryAgent } = require("../src/models/DeliveryAgent");
const { Recycler } = require("../src/models/Recycler");
const { Admin } = require("../src/models/Admin");
const { Wallet } = require("../src/models/Wallet");
const { Reward } = require("../src/models/Reward");
const { Product } = require("../src/models/Product");
const { Order } = require("../src/models/Order");
const { MembershipPurchase } = require("../src/models/MembershipPurchase");
const { ProcessedWebhook } = require("../src/models/ProcessedWebhook");

const PW = "Password@123";

async function seedActors() {
  const trialUser = await User.create({
    fullName: "Trial User",
    email: "trial@example.com",
    password: PW,
    phoneNumber: "+919000000001",
    role: "citizen",
    membershipStatus: "trial",
    streak: 0,
    ecoPoints: 20,
  });
  await Wallet.create({ ownerId: trialUser._id, ownerModel: "User", availableBalance: 0 });

  const memberUser = await User.create({
    fullName: "Member User",
    email: "member@example.com",
    password: PW,
    phoneNumber: "+919000000002",
    role: "citizen",
    membershipStatus: "member",
    streak: 6,
    ecoPoints: 500,
  });
  await Wallet.create({ ownerId: memberUser._id, ownerModel: "User", availableBalance: 500 });

  const supervisor = await Supervisor.create({
    name: "Sup User",
    email: "sup@example.com",
    password: PW,
    phone: "+919000000003",
    role: "supervisor",
  });

  const agent = await DeliveryAgent.create({
    name: "Agent User",
    email: "agent@example.com",
    password: PW,
    phone: "+919000000004",
    role: "delivery_agent",
  });

  const recycler = await Recycler.create({
    companyName: "Green Recycler",
    email: "recycler@example.com",
    password: PW,
    phone: "+919000000005",
    role: "recycler",
  });

  const admin = await Admin.create({
    name: "Admin User",
    email: "admin@example.com",
    password: PW,
    phone: "+919000000006",
    role: "admin",
  });

  return {
    trialUser,
    memberUser,
    supervisor,
    agent,
    recycler,
    admin,
    tokens: {
      trial: generateToken(trialUser),
      member: generateToken(memberUser),
      supervisor: generateToken(supervisor),
      agent: generateToken(agent),
      recycler: generateToken(recycler),
      admin: generateToken(admin),
    },
  };
}

describe("RBAC, Workflows & Payment Integration Tests", () => {
  beforeAll(async () => {
    await connectTestDB();
  });

  afterEach(async () => {
    await clearTestDB();
  });

  afterAll(async () => {
    await closeTestDB();
  });

  it("enforces RBAC on admin, supervisor, delivery, and recycler routes", async () => {
    const { tokens } = await seedActors();

    // Admin routes forbidden to non-admins
    expect(
      (await request(app).get("/api/admin/users").set("Authorization", `Bearer ${tokens.member}`)).status
    ).toBe(403);
    expect(
      (await request(app).get("/api/admin/users").set("Authorization", `Bearer ${tokens.supervisor}`)).status
    ).toBe(403);
    expect(
      (await request(app).get("/api/admin/users").set("Authorization", `Bearer ${tokens.admin}`)).status
    ).toBe(200);

    // Supervisor routes
    expect(
      (await request(app).get("/api/supervisor/dashboard").set("Authorization", `Bearer ${tokens.trial}`)).status
    ).toBe(403);
    expect(
      (await request(app).get("/api/supervisor/dashboard").set("Authorization", `Bearer ${tokens.supervisor}`)).status
    ).toBe(200);

    // Delivery routes
    expect(
      (await request(app).get("/api/delivery/tasks").set("Authorization", `Bearer ${tokens.member}`)).status
    ).toBe(403);
    expect(
      (await request(app).get("/api/delivery/tasks").set("Authorization", `Bearer ${tokens.agent}`)).status
    ).toBe(200);

    // Recycler routes
    expect(
      (await request(app).get("/api/recycler/available").set("Authorization", `Bearer ${tokens.member}`)).status
    ).toBe(403);
    expect(
      (await request(app).get("/api/recycler/available").set("Authorization", `Bearer ${tokens.recycler}`)).status
    ).toBe(200);
  });

  it("completes trial submission -> supervisor approval -> auto-upgrade at streak 5", async () => {
    const { trialUser, tokens } = await seedActors();
    await User.findByIdAndUpdate(trialUser._id, { streak: 4 });

    const sub = await request(app)
      .post("/api/trial/submissions")
      .set("Authorization", `Bearer ${tokens.trial}`)
      .send({ imageUrl: "https://example.com/proof.jpg" });
    expect(sub.status).toBe(201);

    // Rejecting requires remarks
    const badReject = await request(app)
      .patch(`/api/trial/submissions/${sub.body.data._id}/reject`)
      .set("Authorization", `Bearer ${tokens.supervisor}`)
      .send({});
    expect(badReject.status).toBe(400);

    // Approving 5th submission upgrades user to member and grants +50 ecoPoints
    const approve = await request(app)
      .patch(`/api/trial/submissions/${sub.body.data._id}/approve`)
      .set("Authorization", `Bearer ${tokens.supervisor}`);
    expect(approve.status).toBe(200);

    const updated = await User.findById(trialUser._id);
    expect(updated.membershipStatus).toBe("member");
    expect(updated.ecoPoints).toBe(70);
  });

  it("handles waste submission and supervisor status approval", async () => {
    const { memberUser, tokens } = await seedActors();

    const ws = await request(app)
      .post("/api/waste")
      .set("Authorization", `Bearer ${tokens.member}`)
      .send({ proofImageUrls: ["https://example.com/w.jpg"], notes: "Plastic bottles" });
    expect(ws.status).toBe(201);

    const invalidStatus = await request(app)
      .patch(`/api/waste/${ws.body.data._id}/status`)
      .set("Authorization", `Bearer ${tokens.supervisor}`)
      .send({ status: "nonexistent" });
    expect(invalidStatus.status).toBe(400);

    const approve = await request(app)
      .patch(`/api/waste/${ws.body.data._id}/status`)
      .set("Authorization", `Bearer ${tokens.supervisor}`)
      .send({ status: "approved", note: "Cleanly segregated" });
    expect(approve.status).toBe(200);

    const updated = await User.findById(memberUser._id);
    expect(updated.ecoPoints).toBe(550);
  });

  it("enforces wallet withdrawal rules (trial blocked, min amount, balance, success)", async () => {
    const { memberUser, tokens } = await seedActors();

    // Trial users blocked
    const trialWithdraw = await request(app)
      .post("/api/wallet/withdraw")
      .set("Authorization", `Bearer ${tokens.trial}`)
      .send({ amount: 100, method: "upi" });
    expect(trialWithdraw.status).toBe(403);

    // Below minimum
    const lowWithdraw = await request(app)
      .post("/api/wallet/withdraw")
      .set("Authorization", `Bearer ${tokens.member}`)
      .send({ amount: 10, method: "upi" });
    expect(lowWithdraw.status).toBe(400);

    // Insufficient balance
    const highWithdraw = await request(app)
      .post("/api/wallet/withdraw")
      .set("Authorization", `Bearer ${tokens.member}`)
      .send({ amount: 5000, method: "upi" });
    expect(highWithdraw.status).toBe(400);

    // Valid withdrawal
    const okWithdraw = await request(app)
      .post("/api/wallet/withdraw")
      .set("Authorization", `Bearer ${tokens.member}`)
      .send({ amount: 200, method: "upi", payoutDetails: { upiId: "user@upi" } });
    expect(okWithdraw.status).toBe(201);

    const wallet = await Wallet.findOne({ ownerId: memberUser._id });
    expect(wallet.availableBalance).toBe(300);
    expect(wallet.pendingBalance).toBe(200);
  });

  it("creates and redeems rewards while deducting stock and ecoPoints", async () => {
    const { memberUser, tokens } = await seedActors();

    const rewardRes = await request(app)
      .post("/api/rewards")
      .set("Authorization", `Bearer ${tokens.admin}`)
      .send({
        title: "Eco Bottle",
        pointsRequired: 100,
        category: "gift",
        stock: 2,
      });
    expect(rewardRes.status).toBe(201);

    const redeemRes = await request(app)
      .post(`/api/rewards/redeem/${rewardRes.body.data._id}`)
      .set("Authorization", `Bearer ${tokens.member}`);
    expect(redeemRes.status).toBe(200);

    const updatedReward = await Reward.findById(rewardRes.body.data._id);
    const updatedUser = await User.findById(memberUser._id);
    expect(updatedReward.stock).toBe(1);
    expect(updatedUser.ecoPoints).toBe(400);
  });

  it("verifies Razorpay webhook raw-body HMAC signature and idempotency against DB", async () => {
    const { memberUser, recycler } = await seedActors();
    const product = await Product.create({
      recycler: recycler._id,
      name: "Recycled Notebook",
      price: 150,
      stock: 5,
      quantityAvailable: 5,
      manufactureDate: new Date(),
      isApprovedByAdmin: true,
      status: "active",
      isActive: true,
    });
    const order = await Order.create({
      user: memberUser._id,
      items: [{ product: product._id, quantity: 2, unitPrice: 150 }],
      subtotal: 300,
      total: 300,
      paymentStatus: "unpaid",
      razorpayOrderId: "order_int_1",
    });

    const payload = JSON.stringify({
      event_id: "evt_int_1",
      payload: { payment: { entity: { order_id: "order_int_1", id: "pay_int_1" } } },
    });
    const sig = crypto
      .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
      .update(payload)
      .digest("hex");

    // Invalid signature rejected
    const bad = await request(app)
      .post("/api/payments/webhook")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", "invalid")
      .send(payload);
    expect(bad.status).toBe(401);
    expect(await ProcessedWebhook.findOne({ eventId: "evt_int_1" })).toBeNull();

    // Valid signature processes order & decrements stock
    const ok = await request(app)
      .post("/api/payments/webhook")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", sig)
      .set("x-razorpay-event-id", "evt_int_1")
      .send(payload);
    expect(ok.status).toBe(200);
    expect((await Order.findById(order._id)).paymentStatus).toBe("paid");
    expect((await Product.findById(product._id)).stock).toBe(3);

    // Duplicate webhook is idempotent
    const dup = await request(app)
      .post("/api/payments/webhook")
      .set("Content-Type", "application/json")
      .set("x-razorpay-signature", sig)
      .set("x-razorpay-event-id", "evt_int_1")
      .send(payload);
    expect(dup.status).toBe(200);
    expect(dup.body.message).toMatch(/already processed/i);
    expect((await Product.findById(product._id)).stock).toBe(3);
  });

  it("blocks cross-user IDOR on membership payment verification", async () => {
    const { trialUser, memberUser, tokens } = await seedActors();
    const purchase = await MembershipPurchase.create({
      user: trialUser._id,
      plan: "permanent",
      amount: 300,
      binSize: "medium",
      razorpayOrderId: "ord_idor_1",
      paymentStatus: "pending",
    });

    const res = await request(app)
      .post("/api/membership/verify-payment")
      .set("Authorization", `Bearer ${tokens.member}`)
      .send({
        purchaseId: purchase._id.toString(),
        razorpayOrderId: "ord_idor_1",
        razorpayPaymentId: "pay_x",
        razorpaySignature: "sig_x",
      });
    expect(res.status).toBe(403);
    expect((await MembershipPurchase.findById(purchase._id)).paymentStatus).toBe("pending");
    expect(memberUser).toBeDefined();
  });

  it("returns 503 for /api/ai/chat when OPENAI_API_KEY is not configured", async () => {
    const { tokens } = await seedActors();
    const res = await request(app)
      .post("/api/ai/chat")
      .set("Authorization", `Bearer ${tokens.member}`)
      .send({ messages: [{ role: "user", content: "How to segregate plastic?" }] });
    expect(res.status).toBe(503);
  });
});

