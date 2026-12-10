# DukaanMitra — AI-Powered Kirana Store Management Platform

> **Mithu** is your store's warm, Hinglish-fluent AI assistant — powered by **Gemini (`gemini-3.5-flash-lite`)**, **four genuine Model Context Protocol (MCP) servers**, **PostgreSQL + Drizzle ORM**, **Fastify**, **Socket.IO**, and a refined **React + TypeScript + Tailwind + shadcn/ui** commercial SaaS interface.

---

## What DukaanMitra Does

DukaanMitra helps neighbourhood kirana store owners run daily operations effortlessly:

- **Natural Hinglish / Hindi / English Conversations**: Understands orders like *"Bhaiya, 2 Maggi, ek doodh, aur woh wala biscuit jo pichli baar liya tha."*
- **Customer Memory & Recall**: Identifies returning customers, remembers their usual brands/sizes, and personalizes responses.
- **Deterministic Billing & Transactions**: All prices, GST, discounts, and stock deductions are computed deterministically by the backend inside PostgreSQL transactions — never hallucinated by the AI.
- **Smart Substitutions**: Detects out-of-stock items, proposes store-approved alternatives, and waits for explicit customer confirmation before finalizing.
- **Low-Stock Detection & Supplier Reorders**: Surfaces low-stock alerts in real time and drafts WhatsApp-ready supplier reorder messages.
- **Live Operations Cockpit**: Real-time AI response streaming, live MCP tool execution indicators, inventory updates, and order/bill notifications via Socket.IO.

---

## Core Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React, TypeScript, Vite, Tailwind CSS, shadcn/ui, Lucide React, Motion, TanStack Query, Zustand, React Hook Form, Zod, Recharts |
| **Backend** | Node.js (v22+), TypeScript, Fastify, Socket.IO, Zod, Pino |
| **Database** | PostgreSQL, Drizzle ORM, SQL migrations, ACID transactions |
| **AI** | Google Gemini API (`gemini-3.5-flash-lite`) via `@google/genai` |
| **MCP** | Official `@modelcontextprotocol/sdk` using Streamable HTTP transport (`StreamableHTTPServerTransport` / `StreamableHTTPClientTransport`) |
| **Testing** | Vitest, React Testing Library, Playwright |
| **Monorepo** | pnpm workspaces (`apps/web`, `apps/api`, `packages/shared`) |

---

## Documentation Index

- [Project Brief](docs/PROJECT_BRIEF.md) — Problem statement, personas, Mithu personality modes, and UX vision.
- [Architecture](docs/ARCHITECTURE.md) — System design, data flow, central URL config, and end-to-end order execution flow.
- [Database Design](docs/DATABASE_DESIGN.md) — PostgreSQL schema, foreign keys, indexes, paise precision, and idempotency.
- [MCP Contracts](docs/MCP_CONTRACTS.md) — Four isolated MCP servers (`/mcp/inventory`, `/mcp/billing`, `/mcp/customers`, `/mcp/suppliers`) and 29 tool contracts.
- [Socket.IO Events](docs/SOCKET_EVENTS.md) — Room topology, streaming events, operational notifications, and reconnection sync.
- [Judge Demo Script](docs/DEMO_SCRIPT.md) — Step-by-step live demo walkthrough (Aarav / Hide & Seek / Bourbon).
- [Troubleshooting](docs/TROUBLESHOOTING.md) — Common local setup & Windows/Postgres fixes.
- [Final Readiness Report](docs/FINAL_READINESS.md) — Complete acceptance checklist and verified test results.
- [Phase Status](docs/PHASE_STATUS.md) — Phase-by-phase development plan and implementation checklist.

---

## Quick Start (Local Development)

1. Copy `.env.example` to `.env` and configure `DATABASE_URL` and `GEMINI_API_KEY`.
2. Start local PostgreSQL (if not already running):
   ```bash
   docker compose up -d
   ```
3. Install dependencies, run migrations, and seed development data:
   ```bash
   pnpm install
   pnpm db:migrate
   pnpm db:seed
   ```
4. Start both backend (`:3001`) and frontend (`:5173`):
   ```bash
   pnpm dev
   ```
   Demo login credentials (local dev only):
   - Owner: `owner@sharmakirana.in` / `Kirana@123` (or click **Demo Owner**)
   - Staff: `staff@sharmakirana.in` / `Staff@123` (or click **Demo Staff**)

5. Run verification & tests:
   ```bash
   pnpm typecheck
   pnpm build
   pnpm test
   ```

> **Current Status**: Phase 6 Complete — Hackathon Demo Ready! See [docs/FINAL_READINESS.md](docs/FINAL_READINESS.md).
