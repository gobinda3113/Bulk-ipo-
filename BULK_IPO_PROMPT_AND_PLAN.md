# Bulk IPO Result Checker (Nepal CDSC) — Prompt, Spec & Implementation Guide

This file is the **single source of truth** for *what* to build and *how* to implement it. Keep it updated as the product evolves.

---

## Role & product vision

**Act as a Principal Full-Stack Engineer and UX Architect.** Build a **production-ready “Bulk IPO Result Checker”** for the **Nepal Stock Market** (CDSC IPO result portal).

---

## Tech stack (target)

| Layer | Choice |
|--------|--------|
| **Frontend** | React (Vite) with **TypeScript**, **Tailwind CSS** (dark theme default), **Lucide React**, **Framer Motion** |
| **Backend** | Node.js, **Express.js** |
| **Scraping / anti-bot** | **`puppeteer`** + **`puppeteer-extra-plugin-stealth`** (important for CDSC / Cloudflare), **or** `axios` + `tough-cookie` if headless is too heavy |
| **Storage** | **Browser `localStorage`** only for BOID list + statuses. **Server**: in-memory store (`node-cache` or `Map`) for **session IDs** and cookie/browser context, with **TTL ~10 minutes** (spec); current code uses **30 min** idle cleanup — align intentionally |

---

## Architecture: sequential “engine” (why bulk is a loop)

The CDSC flow effectively needs a **fresh CAPTCHA (and session cookies) per BOID check**. So “bulk check” is **not** one server batch job — it is a **frontend-orchestrated sequential loop** with one CAPTCHA per step.

### Workflow

1. User picks a **company** and clicks **Check All**.
2. Frontend opens a **full-screen CAPTCHA modal**.
3. App gets a **fresh CAPTCHA** for **BOID #1**; user enters CAPTCHA and submits.
4. Result is fetched, **persisted to `localStorage`**, table updates.
5. Modal immediately loads a **new CAPTCHA** for **BOID #2**.
6. Repeat until all BOIDs are done.

### Wrong CAPTCHA behavior (required)

- If CDSC returns **wrong / invalid CAPTCHA**: **do not skip** the BOID.
- Call **`/api/refresh-captcha`** (or equivalent), **stay on the same BOID**, show **“Incorrect, try again”** (or server message), keep modal open.

---

## External CDSC endpoints (backend proxy targets)

These are consumed **only from the backend** (proxy), not from the browser (CORS, cookies, bot protection).

- `GET https://iporesult.cdsc.com.np/result/companyShares/fileUploaded` — company list + initial CAPTCHA context (as used by their app)
- `POST https://iporesult.cdsc.com.np/result/result/check` — allotment check

*Note: The current repo may use **Puppeteer against the live site** instead of raw REST calls. That is a valid implementation path if the API shape is unstable or cookie-bound; document which approach is canonical once chosen.*

---

## Internal API specification (Express → React)

| Method | Path | Body / query | Returns |
|--------|------|----------------|---------|
| **GET** | `/api/init` | — | First CAPTCHA **Base64**, internal **`sessionId`**, and company list (or enough to populate dropdown) |
| **POST** | `/api/refresh-captcha` | `{ sessionId }` | New CAPTCHA **Base64** on the **same** session (cookies preserved) |
| **POST** | `/api/check-single` | `{ sessionId, companyShareId, boid, captcha }` | `{ success: boolean, message: string }` — e.g. Allotted / Not Allotted / Error |
| **GET** | `/api/companies` | — | Cached company list for dropdowns |

### Naming alignment with this repo (implemented)

Backend (`backend/routes/ipoRoutes.js`) now exposes:

- **`GET /api/init`** — Puppeteer session, `sessionId` (UUID), `captchaBase64`, `companies[]`
- **`POST /api/refresh-captcha`** — `{ sessionId }` → `{ captchaBase64 }`
- **`POST /api/check-single`** — `{ sessionId, companyShareId, boid, captcha }` (resolves label from cached `companies`)
- **`GET /api/companies?sessionId=`** — cached dropdown list for that session
- **`DELETE /api/session`** — close browser / drop session

---

## Frontend requirements (React + TypeScript)

### `localStorage` data model

```ts
Array<{
  boid: string;
  name: string;
  status: 'pending' | 'allotted' | 'not_allotted' | 'error';
  attempts: number;
}>
```

### UI

- **Dark theme** by default.
- **Top bar**: company dropdown, **Add BOID**, **Check All**.
- **Main area**: table of all saved BOIDs with status.

### Full-screen CAPTCHA modal

- **Full viewport** overlay (minimize distraction).
- Copy: **“Checking BOID: [Name] ([BOID]) — Progress: 2/15”**.
- Show **Base64** CAPTCHA image (`data:image/...;base64,...`).
- **Refresh CAPTCHA** button.
- Input **auto-focus**; **Enter** submits.
- Wrong CAPTCHA: refresh + same BOID + inline error (see workflow above).

### Key files to implement (spec)

- `App.tsx`
- `BoidTable.tsx`
- `CaptchaModal.tsx`
- `useQueueManager.ts` — sequential loop: init session → per BOID: show modal → check → update storage → next captcha

### Repo status

- Frontend: **Vite + React + TypeScript**, Tailwind, Lucide, Framer Motion — `src/App.tsx`, `components/BoidTable.tsx`, `components/CaptchaModal.tsx`, `hooks/useQueueManager.ts`, `lib/storage.ts`.
- API base URL: **`import.meta.env.VITE_API_URL`** (default `http://localhost:3001/api`).

---

## Backend requirements (Node + Express)

- **Session manager**: on init, create **`sessionId`** (prefer **UUID**), store browser context or cookie jar **in memory**, **TTL** (spec: **10 minutes**; tune vs infra).
- **`/api/check-single`**: resolve `sessionId`, forward request with **correct cookies** for that session, parse CDSC response, return structured JSON.
- **Errors**: timeouts, upstream **502**, closed browser — return safe JSON + HTTP status so React **never assumes** unstructured throws.
- **Optional:** `GET /api/companies` if companies are cached at init to avoid re-scraping.

### Repo status

- `backend/controllers/ipoController.js`: **Puppeteer Extra + Stealth**, UUID sessions, companies cached per session, **`reloadPage` helper**, idle **TTL 10 minutes**.

---

## Directory structure (target)

```text
anti/
  BULK_IPO_PROMPT_AND_PLAN.md    ← this file
  frontend/
    index.html
    vite.config.ts
    src/
      main.tsx
      App.tsx
      components/
        BoidTable.tsx
        CaptchaModal.tsx
      hooks/
        useQueueManager.ts
      lib/
        storage.ts              ← localStorage read/write + types
  backend/
    package.json
    server.ts                   ← or server.js: express app + mount /api/*
    routes/
    controllers/
    services/
      sessionStore.ts           ← Map + TTL helpers (optional extract)
```

---

## Local testing checklist

1. **Backend:** `npm install`, run server with CORS allowing Vite origin (`http://localhost:5173`).
2. **Frontend:** `npm run dev`, point API base URL to backend (env e.g. `VITE_API_URL`).
3. **Flow:** Start session → pick company → add 2–3 test BOIDs → Check All → solve CAPTCHAs sequentially → confirm `localStorage` persistence after refresh.
4. **Failure modes:** kill browser session server-side, submit bad CAPTCHA, unplug network — UI should show messages, not white screen.

---

## Output expectations (from original prompt)

- Complete, **clean** directory structure.
- **`server.ts` / `server.js`**: Express + Puppeteer/Stealth **or** Axios proxy — **documented**, **commented** where non-obvious.
- React pieces: **`App.tsx`**, **`BoidTable.tsx`**, **`CaptchaModal.tsx`**, **`useQueueManager.ts`** — production-minded, **ready for local test**.

---

*End of prompt and plan. Preserve this section when merging future edits; add deltas below.*

### Changelog

- **2026-04-04:** Initial file created from user prompt; mapped to existing `ipoRoutes` / `ipoController`; noted TS migration, route naming, `reloadPage` gap, session TTL difference.
- **2026-04-04:** Spec-aligned routes (`GET /init`, `POST /check-single`, `GET /companies`), UUID + 10m TTL, TypeScript frontend with `useQueueManager` and `storage` model.
