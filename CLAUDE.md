# Safar Mubarak Sharaf Allocation System — Project Guide (`CLAUDE.md`)

## 1. What the App Does
A passcode-protected web application for managing and allocating **Sharaf** to faculty members (**Khidmatguzaar**) across multiple **Safar Mubarak** events.
- Manages a master directory of Khidmatguzaar (imported from Excel, using `ITS` number as the unique identifier to automatically deduplicate entries) and a master list of Sharaf.
- Supports creating and switching between multiple events, viewing **Current Event** vs. **Overall** allocation statistics, expanding a **📜 History** timeline under any person to see every Sharaf they received in past events, printing 4×2 inch labels, and exporting allocations to Excel.
- Displays automatic **⚠️ Duplicate Allocation Warnings** (both before clicking Allocate and in the allocations table) if a person is assigned a Sharaf they already received in a previous event.
- Protected by server-enforced passcode authentication (`APP_PASSWORD` environment variable) with `HttpOnly` HMAC-signed session cookies.

## 2. How It's Structured
- `index.html` — Main single-page application UI with Google Fonts (`Inter` for English, `Amiri` for Arabic), ExcelJS, passcode login overlay, Event selector bar, Master panel, Allocation panel, and print views.
- `style.css` — Custom dark/gold modern styling, Arabic typography rules, passcode login screen, and expandable history panels.
- `app.js` — All frontend logic: passcode login/lock session handling, Excel import with ITS deduplication, multi-event state filtering, current vs. overall stats, expandable history toggles, duplicate Sharaf detection, label printing, and Excel export.
- `server.py` — Zero-dependency Python HTTP server that serves strictly allowlisted static files (`index.html`, `style.css`, `app.js`, `logo.png`), handles passcode authentication (`/api/auth/login`, `/api/auth/logout`, `/api/auth/status`), healthcheck (`/api/health`), and persists all application data atomically to `DATA_DIR/database.json` (with `database.backup.json` fallback) via `/api/data`.
- `Dockerfile` & `.dockerignore` — Python 3.12 Alpine container image exposing port `3000` (and `80` in `PRODUCTION=1`) with `DATA_DIR=/data` for persistent Coolify volume storage.
- `database.json` (git-ignored) — Local JSON database holding `events`, `sharaf`, `khidmatguzaar`, and `allocations`.
- `.env` (git-ignored) — Local environment configuration (`APP_PASSWORD`).
- `start-server.command` — Double-clickable macOS launcher script that starts `server.py` on port `8080`.
- `logo.png` — Header emblem.

## 3. How to Run It Locally
- **One-Click (macOS):** Double-click `start-server.command` in Finder.
- **From Terminal:**
  ```bash
  cd /Users/tag/.gemini/antigravity/scratch/safar-mubarak-sharaf
  python3 server.py
  ```
  Then open `http://localhost:8080` in your browser and enter the `APP_PASSWORD` from `.env`.

## 4. How to Deploy It (Contabo VPS + Coolify)
- **GitHub Repository:** `https://github.com/tag1427/safar-mubarak-sharaf.git` (`database.json` and `.env` are excluded from Git).
- **Production Server:** **Contabo VPS** managed via **Coolify** (`Dockerfile` build pack, Port `3000`).
- **Live URL:** `https://sharaf.tagsolutions.cloud-ip.cc`
- **Persistent Volume:** Coolify mounts a persistent volume to `/data` (`DATA_DIR=/data`) so `/data/database.json`, `/data/database.backup.json`, and `/data/.session_secret` persist across redeployments.
- **Environment Variables:** `APP_PASSWORD` (passcode to unlock the app) and `DATA_DIR=/data`.

## 5. What's Finished
- Multi-event management and event vs. overall dashboard statistics.
- Excel import for Khidmatguzaar with automatic duplicate removal by `ITS` column.
- Expandable `📜 History` panels in both the Master list and Allocation selection form.
- Pre-allocation red warning banner and table `⚠️` icon (with click popup showing which past event had the duplicate Sharaf).
- `Amiri` Arabic font integration across the entire app, labels, and Excel export.
- Passcode login gate, `server.py` static allowlist & atomic JSON persistence, and Docker/Coolify deployment configuration.
