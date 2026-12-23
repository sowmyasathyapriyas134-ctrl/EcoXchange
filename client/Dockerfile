# ==========================================================
# EcoXchange Frontend - Production Multi-Stage Dockerfile
# ==========================================================

# Stage 1: Build React + Vite production bundle
FROM node:20-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./

# react-leaflet@4.2.1 declares peer react@^18 while project uses react@^19
# (unused in current src/; tracked in audit/remaining risks). Use --legacy-peer-deps
# until react-leaflet is upgraded to v5 or removed.
RUN npm ci --legacy-peer-deps

# Build-time public environment configuration (NEVER pass backend secrets)
ARG VITE_APP_NAME=EcoXchange
ARG VITE_APP_URL=
ARG VITE_API_URL=/api
ARG VITE_SOCKET_URL=
ARG VITE_GOOGLE_MAPS_API_KEY=
ARG VITE_RAZORPAY_KEY_ID=
ARG VITE_ENABLE_PHONE_AUTH=true
ARG VITE_ENABLE_DEMO_AUTH=false

ENV VITE_APP_NAME=$VITE_APP_NAME \
    VITE_APP_URL=$VITE_APP_URL \
    VITE_API_URL=$VITE_API_URL \
    VITE_SOCKET_URL=$VITE_SOCKET_URL \
    VITE_GOOGLE_MAPS_API_KEY=$VITE_GOOGLE_MAPS_API_KEY \
    VITE_RAZORPAY_KEY_ID=$VITE_RAZORPAY_KEY_ID \
    VITE_ENABLE_PHONE_AUTH=$VITE_ENABLE_PHONE_AUTH \
    VITE_ENABLE_DEMO_AUTH=$VITE_ENABLE_DEMO_AUTH

COPY . .

RUN npm run build

# Stage 2: Serve static assets with unprivileged Nginx
FROM nginx:1.27-alpine AS runtime

# Only substitute ${BACKEND_URL} in template (preserve Nginx variables like $uri, $host)
ENV BACKEND_URL=http://backend:5000 \
    NGINX_ENVSUBST_FILTER=^BACKEND_URL$

# Configure Nginx to run cleanly as non-root 'nginx' user on port 8080
RUN rm -f /etc/nginx/conf.d/default.conf \
 && mkdir -p /etc/nginx/templates /var/cache/nginx /var/log/nginx /tmp/nginx \
 && sed -i 's,/run/nginx.pid,/tmp/nginx.pid,g' /etc/nginx/nginx.conf \
 && sed -i '/^user[[:space:]]/d' /etc/nginx/nginx.conf \
 && chown -R nginx:nginx /var/cache/nginx /var/log/nginx /etc/nginx/conf.d /tmp/nginx /usr/share/nginx/html

COPY --chown=nginx:nginx nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=builder --chown=nginx:nginx /app/dist /usr/share/nginx/html

USER nginx

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/nginx-health || exit 1

CMD ["nginx", "-g", "daemon off;"]
