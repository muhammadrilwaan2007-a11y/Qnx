# TimeVault RT — Production Deployment Guide (Vercel + Render)

This guide explains how to deploy **TimeVault RT** publicly with the **React + Vite Frontend on Vercel** and the **Node.js + Express + Socket.IO + SQLite Backend on Render** in **Demo Mode**.

---

## Architecture Overview & Honest Limitations

- **Vercel (Frontend):** Hosts `frontend/` as a static Vite SPA (`frontend/dist/`), with [frontend/vercel.json](../frontend/vercel.json) handling SPA fallback rewrites so direct navigation and browser refresh work on `/`, `/laboratory`, `/vault/TV-0001`, `/replay`, `/compare`, `/reports/:id`, and `/settings`.
- **Render (Backend Web Service):** Hosts `backend/` as a persistent Node.js (`>=22.13.0`) web service with an attached Render Persistent Disk at `/var/data` for SQLite (`timevault.db`), serving REST APIs and WebSocket/Socket.IO telemetry.
- **Important TCP Port 7000 Limitation on Render:**
  - **Render Web Services only route public HTTPS/WSS traffic to `PORT` (e.g. `10000`). They do NOT expose arbitrary raw inbound TCP ports such as `TCP_PORT=7000` to external devices.**
  - Therefore, a Render-hosted backend operates in **Demo Mode** (deterministic simulation, incident persistence, Failure DNA, Causality Map, Replay, Parallel Reality, JSON/CSV exports).
  - The raw QNX TCP ingestion listener (`tcpServer.js`) remains intact and configurable via `TCP_ENABLED`, `TCP_HOST`, and `TCP_PORT`. To connect a **live QNX 8.0 target (`timevault-agent`) over TCP port `7000`**, host `backend/` on a TCP-capable VPS, cloud VM, or local network host with port `7000` open (rather than Render Web Services).

---

## Step 1: Deploy Backend on Render (`backend/`)

You can either deploy using the root [render.yaml](../render.yaml) Blueprint or configure the service manually:

1. In the **Render Dashboard**, click **New +** -> **Web Service** (or **Blueprint** if using `render.yaml`).
2. Connect your GitHub repository: `https://github.com/muhammadrilwaan2007-a11y/Qnx.git`.
3. Configure service settings:
   - **Root Directory:** `backend`
   - **Runtime:** `Node` (requires Node `>=22.13.0`, declared in `backend/package.json` `engines`)
   - **Plan:** Persistent Web Service (e.g., **Starter**, required to attach a Persistent Disk; Render Free instances have ephemeral storage and do not support Persistent Disks)
   - **Build Command:** `npm install`
   - **Start Command:** `npm run db:migrate && npm start`
   - **Health Check Path:** `/api/health`
4. Add a **Persistent Disk**:
   - **Name:** `timevault-sqlite-data`
   - **Mount Path:** `/var/data`
   - **Size:** `1 GB`
5. Set **Environment Variables** in Render (replace tokens with strong random secrets; production startup intentionally rejects placeholder secrets):

| Variable | Required Value |
|---|---|
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `FRONTEND_URL` | `https://your-vercel-app.vercel.app` *(update after Step 2, or redeploy)* |
| `DATABASE_PATH` | `/var/data/timevault.db` |
| `DEFAULT_MODE` | `demo` |
| `TCP_ENABLED` | `true` *(binds internal TCP listener cleanly without affecting HTTP `PORT`)* |
| `TCP_HOST` | `0.0.0.0` |
| `TCP_PORT` | `7000` |
| `QNX_TARGET_TOKEN` | `<generate-strong-random-32+-char-secret>` |
| `CONTROL_API_TOKEN` | `<generate-strong-random-32+-char-secret>` |
| `ENABLE_LIVE_FAULT_INJECTION` | `false` |
| `AI_ENABLED` | `false` *(optional; requires `GEMINI_API_KEY` if enabled)* |

> Note: Do **not** manually hardcode `PORT`; Render automatically injects `PORT`. Note also that running `npm run db:migrate` in the **Start Command** (not the Build Command) ensures `/var/data` is mounted before SQLite runs migrations.

6. Deploy and verify `https://<your-render-service>.onrender.com/api/health` returns `200 OK` with `"database": "available"`.

---

## Step 2: Deploy Frontend on Vercel (`frontend/`)

1. In the **Vercel Dashboard**, click **Add New...** -> **Project** and import `https://github.com/muhammadrilwaan2007-a11y/Qnx.git`.
2. Configure Build & Output Settings (Vercel reads [frontend/vercel.json](../frontend/vercel.json) automatically when Root Directory is set to `frontend`):
   - **Root Directory:** `frontend`
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Add **Environment Variables** in Vercel:

| Variable | Value |
|---|---|
| `VITE_API_URL` | `https://<your-render-service>.onrender.com` *(no trailing slash)* |
| `VITE_SOCKET_URL` | `https://<your-render-service>.onrender.com` *(no trailing slash)* |
| `VITE_DEFAULT_MODE` | `demo` |

4. Click **Deploy**.
5. Copy your final Vercel domain (e.g., `https://timevault-rt.vercel.app`), set it as `FRONTEND_URL` in Render (comma-separated if adding a custom domain, e.g. `https://timevault-rt.vercel.app,https://timevault.example.com`), and redeploy the Render backend so Express CORS and Socket.IO accept your Vercel origin.

---

## Step 3: Post-Deploy Verification Checklist

1. Open `https://your-vercel-app.vercel.app` and verify the top bar reads **`SIMULATED (API)`** and **`HOST BACKEND SIMULATOR`**.
2. Refresh the browser directly on `/laboratory`, `/vault/TV-0001`, `/replay`, `/compare`, and `/reports/TV-0001` — confirm no `404` page appears.
3. Inject a fault in `/laboratory`, open the captured incident, verify Socket.IO real-time updates work, and export JSON / CSV.
4. Confirm in `NODE_ENV=production` that unauthenticated requests cannot switch the shared backend out of Demo Mode (`POST /api/system/mode` with `{"mode":"live"}` returns `401 UNAUTHORIZED_MODE_SWITCH` without `CONTROL_API_TOKEN`).
