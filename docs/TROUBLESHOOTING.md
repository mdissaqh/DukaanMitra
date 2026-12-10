# Troubleshooting Guide — DukaanMitra

## 1. PostgreSQL Connection Refused (`ECONNREFUSED 127.0.0.1:5432`)
- Ensure local PostgreSQL is running, or start the included Docker container:
  ```bash
  docker compose up -d
  ```
- Verify `DATABASE_URL` in `.env` matches your PostgreSQL user/password/database (`dukaanmitra`).
- Apply migrations and seed data:
  ```bash
  pnpm db:migrate
  pnpm db:seed
  ```

## 2. Windows Application Control Blocks `pnpm.exe` or `rollup.win32-x64-msvc.node`
- **Rollup**: Already solved in root `package.json` via `"pnpm": { "overrides": { "rollup": "npm:@rollup/wasm-node@^4.30.0" } }`.
- **pnpm CLI**: If `pnpm.exe` is blocked by Windows App Control, invoke the pure-JS entrypoint:
  ```powershell
  node "$env:APPDATA\npm\node_modules\pnpm\bin\pnpm.cjs" dev
  ```

## 3. Gemini API Errors or Missing Key
- Verify `GEMINI_API_KEY` is set in `.env` (never in `VITE_*` variables).
- Verify `GEMINI_MODEL=gemini-3.5-flash-lite`.
- If Gemini rate-limits or fails, Mithu logs the error to `agent_runs` and returns a safe fallback message without charging or deducting stock.

## 4. Socket.IO Shows "Connecting…"
- Ensure the backend (`apps/api` on `:3001`) is running and you are signed in (Socket.IO authenticates via the HTTP-only `dm_session` cookie).
- Check that `VITE_API_BASE_URL` is empty (`""`) in local dev so Vite proxies `/api` and `/socket.io` cleanly.
