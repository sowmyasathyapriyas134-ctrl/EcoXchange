# ==========================================================
# EcoXchange Backend - Production Multi-Stage Dockerfile
# ==========================================================

# Stage 1: Install production dependencies only
FROM node:20-alpine AS deps

WORKDIR /app

COPY package.json package-lock.json ./

RUN npm ci --omit=dev && npm cache clean --force

# Stage 2: Minimal non-root runtime image
FROM node:20-alpine AS runtime

ENV NODE_ENV=production \
    PORT=5000 \
    HOST=0.0.0.0

WORKDIR /app

# Copy production dependencies and application source owned by non-root 'node' user
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./package.json
COPY --chown=node:node src ./src

# Drop privileges to non-root user
USER node

EXPOSE 5000

# Database-aware readiness check using built-in Node fetch (no curl required)
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Run node directly so SIGTERM/SIGINT reach the graceful shutdown handler
CMD ["node", "src/server.js"]

