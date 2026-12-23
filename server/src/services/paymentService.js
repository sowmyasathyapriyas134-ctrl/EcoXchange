const Razorpay = require("razorpay");
const crypto = require("crypto");
const { Payment } = require("../models/Payment");
const { MembershipPlan } = require("../models/MembershipPlan");

function getRazorpayClient() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) return null;
  return new Razorpay({
    key_id: keyId,
    key_secret: keySecret,
  });
}

// Keep exported client reference for backward compatibility
const razorpay = getRazorpayClient();

/**
 * Timing-safe HMAC-SHA256 verification helper.
 */
function verifySignatureHmac(payload, signature, secret) {
  if (!secret || typeof signature !== "string" || !signature.length) {
    return false;
  }
  if (payload === undefined || payload === null) {
    return false;
  }

  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("hex");

  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const receivedBuf = Buffer.from(signature, "utf8");

  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

const createOrder = async (planId, userId) => {
  const client = getRazorpayClient();
  if (!client) {
    const err = new Error("Razorpay is not configured");
    err.statusCode = 503;
    throw err;
  }

  const plan = await MembershipPlan.findById(planId);
  if (!plan || !plan.isActive) {
    const err = new Error("Membership plan not available");
    err.statusCode = 400;
    throw err;
  }

  // Amount in paise
  const amount = Math.round(Number(plan.price) * 100);

  const order = await client.orders.create({
    amount,
    currency: "INR",
    receipt: `rcpt_${userId}_${planId}_${Date.now()}`,
    payment_capture: 1,
  });

  const payment = await Payment.create({
    user: userId,
    membershipPlan: plan._id,
    razorpayOrderId: order.id,
    amount,
    currency: "INR",
    status: "created",
  });

  return {
    payment,
    razorpayOrderId: order.id,
    amount,
    currency: order.currency,
  };
};

/**
 * Verifies Razorpay Checkout client signature (orderId|paymentId).
 */
const verifyPayment = async (signature, orderId, paymentId) => {
  if (!orderId || !paymentId || !signature) return false;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) return false;
  const body = `${orderId}|${paymentId}`;
  return verifySignatureHmac(body, signature, secret);
};

/**
 * Verifies Razorpay Webhook signature (x-razorpay-signature) over raw request body bytes.
 * Requires RAZORPAY_WEBHOOK_SECRET; fails closed if missing.
 */
const verifyWebhookSignature = (rawBody, signature) => {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!webhookSecret) {
    console.warn("[payments] RAZORPAY_WEBHOOK_SECRET is not configured; rejecting webhook.");
    return false;
  }
  if (!Buffer.isBuffer(rawBody) && typeof rawBody !== "string") {
    return false;
  }
  return verifySignatureHmac(rawBody, signature, webhookSecret);
};

const createRazorpayOrder = async (amountInRupees, receipt) => {
  const client = getRazorpayClient();
  if (!client) {
    if (process.env.NODE_ENV === "production") {
      const err = new Error("Payment gateway is not configured");
      err.statusCode = 503;
      throw err;
    }
    return null; // Demo mode fallback allowed only outside production
  }
  const amount = Math.round(Number(amountInRupees) * 100);
  return client.orders.create({
    amount,
    currency: "INR",
    receipt,
    payment_capture: 1,
  });
};

module.exports = {
  createOrder,
  verifyPayment,
  verifyWebhookSignature,
  verifySignatureHmac,
  createRazorpayOrder,
  razorpay,
};
