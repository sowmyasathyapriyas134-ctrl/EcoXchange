/**
 * Shared CORS origin helper for Express and Socket.IO.
 * Reads comma-separated ALLOWED_ORIGINS and CLIENT_URL.
 * Never falls back to wildcard "*" with credentials enabled.
 */

const DEV_DEFAULT_ORIGINS = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

function parseOrigins(value) {
  if (!value || typeof value !== "string") return [];
  return value
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

function getAllowedOrigins() {
  const configured = [
    ...parseOrigins(process.env.ALLOWED_ORIGINS),
    ...parseOrigins(process.env.CLIENT_URL),
  ];

  const isProd = process.env.NODE_ENV === "production";
  const list = isProd ? configured : [...configured, ...DEV_DEFAULT_ORIGINS];

  return Array.from(new Set(list));
}

function isOriginAllowed(origin) {
  if (!origin) return true; // non-browser / same-origin / healthcheck requests
  const normalized = String(origin).trim().replace(/\/+$/, "");
  return getAllowedOrigins().includes(normalized);
}

function createCorsOriginValidator() {
  return (origin, callback) => {
    if (isOriginAllowed(origin)) {
      return callback(null, true);
    }
    return callback(new Error("Not allowed by CORS"));
  };
}

module.exports = {
  getAllowedOrigins,
  isOriginAllowed,
  createCorsOriginValidator,
};

