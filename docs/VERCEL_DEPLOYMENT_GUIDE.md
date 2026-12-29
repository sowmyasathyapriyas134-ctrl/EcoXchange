# EcoXchange – Vercel Frontend Deployment Guide

> **Platform:** Vercel  
> **Frontend Directory:** `client/`  
> **Backend (existing):** Render (`https://<your-render-service>.onrender.com`)  
> **Database:** MongoDB Atlas (never accessed from frontend)

---

## 1. Project Import Steps

1. Open **Vercel Dashboard -> Add New -> Project**.
2. Import `sowmyasathyapriyas134-ctrl/EcoXchange` (`main` branch).
3. Set **Root Directory** to `client`.
4. Confirm build settings (also encoded in `client/vercel.json`):
   - **Framework Preset:** `Vite`
   - **Install Command:** `npm ci --legacy-peer-deps` *(required until unused `react-leaflet@4.2.1` is upgraded to v5 or removed)*
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`

---

## 2. Environment Variables (Public `VITE_*` Only)

Configure in **Vercel Dashboard -> Project -> Settings -> Environment Variables** (Production & Preview).

| Variable | Value | Notes |
|---|---|---|
| `VITE_APP_NAME` | `EcoXchange` | Public app name |
| `VITE_APP_URL` | `https://<your-vercel-domain>` | Public frontend origin |
| `VITE_API_URL` | `https://<your-render-service>.onrender.com/api` | **Required** — points Axios at Render backend |
| `VITE_SOCKET_URL` | `https://<your-render-service>.onrender.com` | Optional — defaults to `VITE_API_URL` minus `/api` |
| `VITE_RAZORPAY_KEY_ID` | `rzp_live_...` (or `rzp_test_...` for Preview) | Public Razorpay Checkout key ID **only** |
| `VITE_GOOGLE_MAPS_API_KEY` | Browser-restricted Maps key | Restrict by HTTP referrer in Google Cloud |
| `VITE_ENABLE_PHONE_AUTH` | `true` | Feature flag |
| `VITE_ENABLE_DEMO_AUTH` | `false` | Keep `false` in Production |

> **Security rule:** Never add `MONGODB_URI`, `DATABASE_URL`, `JWT_SECRET`, `QR_SECRET`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `CLOUDINARY_API_SECRET`, or `OPENAI_API_KEY` to Vercel. All `VITE_*` variables are embedded into public browser JavaScript at build time.

---

## 3. SPA Routing Configuration

`client/vercel.json` configures the rewrite:

```json
{ "source": "/(.*)", "destination": "/index.html" }
```

This ensures direct navigation and browser refreshes on nested React Router paths (`/member/dashboard`, `/supervisor/verifications`, `/delivery/tasks`, `/recycler/shipments`, `/admin-sowmya/dashboard`, etc.) serve `index.html` instead of returning a Vercel `404`. All existing route guards (`PrivateRoute`, `RoleRoute`, `AdminProtectedRoute`) remain unchanged.

---

## 4. Avoiding Duplicate Deployments with GitHub Actions

When `.github/workflows/cd.yml` controls production deployments after CI passes:
- Disable Vercel's automatic production Git deployments in **Project Settings -> Git** (or use `"git": { "deploymentEnabled": { "main": false } }` once CD tokens are configured).
- Keep Preview deployments enabled for pull requests if desired.

---

## 5. Deployment Verification Checklist

1. `https://<your-vercel-domain>/` loads EcoXchange Landing Page (`200`).
2. Refreshing `https://<your-vercel-domain>/member/dashboard` redirects to `/login` (not Vercel `404`).
3. Browser DevTools -> Network confirms API requests target `https://<your-render-service>.onrender.com/api/...` (no `localhost`).
4. Socket.IO connects via `wss://<your-render-service>.onrender.com/socket.io/` after login.
5. Render `CLIENT_URL` and `ALLOWED_ORIGINS` include the exact Vercel HTTPS origin (no CORS errors).

---

## 6. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `npm ci` peer dependency error (`react-leaflet@4.2.1`) | Unused React 18 peer dependency with React 19 | Ensure Install Command is `npm ci --legacy-peer-deps` |
| `404` on `/member/dashboard` refresh | Missing SPA rewrite | Verify `client/vercel.json` is committed and Root Directory is `client` |
| CORS error on API / Socket.IO | Render allowlist missing Vercel origin | Add exact `https://<your-vercel-domain>` to Render `CLIENT_URL` & `ALLOWED_ORIGINS` |
| Old API URL baked into site | Vite embeds `VITE_*` at build time | Update env var in Vercel and trigger a fresh **Redeploy** |

