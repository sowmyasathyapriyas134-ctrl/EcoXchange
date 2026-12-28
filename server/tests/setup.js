"use strict";

process.env.NODE_ENV = "test";
process.env.MONGODB_URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/ecoxchange_test_placeholder";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test_jwt_secret_for_jest_suite";
process.env.QR_SECRET = process.env.QR_SECRET || "test_qr_secret_for_jest_suite";
process.env.RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || "test_rzp_key_secret";
process.env.RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || "test_rzp_webhook_secret";
process.env.CLIENT_URL = process.env.CLIENT_URL || "http://localhost:5173";
process.env.OTP_BYPASS = "false";
process.env.ECO_DEMO_AUTH = "false";
// Ensure external services are not hit during tests
delete process.env.OPENAI_API_KEY;
delete process.env.CLOUDINARY_CLOUD_NAME;
delete process.env.CLOUDINARY_API_KEY;
delete process.env.CLOUDINARY_API_SECRET;
delete process.env.RAZORPAY_KEY_ID;
delete process.env.FIREBASE_PROJECT_ID;
delete process.env.FIREBASE_CLIENT_EMAIL;
delete process.env.FIREBASE_PRIVATE_KEY;
