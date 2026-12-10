# DukaanMitra — AI-Powered Kirana Store Management Platform

> **Problem Statement 3 – Kirana Store Agent**  
> **Mithu** is an intelligent, multilingual kirana store assistant backed by **four isolated Model Context Protocol (MCP) servers (38 tools)**, **PostgreSQL 16 + Drizzle ORM**, **Fastify**, **Socket.IO**, and a **React + TypeScript + Tailwind CSS** retail cockpit.

---

# 🎬 Watch DukaanMitra in Action – 2-Minute Project Demo

> **[▶️ Watch / Open Project Demo Video (`./tutorial.mp4`)](./tutorial.mp4)**  
> *(Note: GitHub README Markdown does not render repository-relative `.mp4` files as inline HTML `<video>` players; clicking the link above opens [`./tutorial.mp4`](./tutorial.mp4) directly in the repository.)*

This walkthrough video demonstrates the complete DukaanMitra platform end-to-end:

- **Mithu multilingual AI customer ordering** (English, Hinglish, Hindi, Kannada).
- **Four isolated MCP servers and real tool execution** over Streamable HTTP.
- **Customer memory and inventory management** (including substitutions).
- **Shared cart, billing, and PDF invoice generation**.
- **Near-expiry promotions (`₹200` threshold) and FEFO batch allocation**.
- **Automatic low-stock detection** when stock falls below `10`.
- **Live Store Agent ↔ Supplier Agent negotiation**.
- **Partial supplier approvals** and supplier batch expiry import.
- **Real-time MCP Activity Inspector** inside `/assistant`.

---

## Table of Contents

- [🎬 Watch Project Demo](#-watch-dukaanmitra-in-action--2-minute-project-demo)
1. [Project Overview](#1-project-overview)
2. [Problem Statement](#2-problem-statement)
3. [Our Solution – DukaanMitra and Mithu](#3-our-solution--dukaanmitra-and-mithu)
4. [Quick Start for Judges](#4-quick-start-for-judges)
5. [Key Features](#5-key-features)
6. [Live Demo / Deployment Links](#6-live-demo--deployment-links)
7. [Screenshots and Demo Video](#7-screenshots-and-demo-video)
8. [System Architecture](#8-system-architecture)
9. [MCP Architecture](#9-mcp-architecture)
10. [All Four MCP Servers and Their Tools](#10-all-four-mcp-servers-and-their-tools)
11. [Technology Stack](#11-technology-stack)
12. [Complete Project Structure](#12-complete-project-structure)
13. [Prerequisites](#13-prerequisites)
14. [Installation and Setup](#14-installation-and-setup)
15. [Environment Configuration](#15-environment-configuration)
16. [Database Setup, Migrations and Seeding](#16-database-setup-migrations-and-seeding)
17. [Running the Application](#17-running-the-application)
18. [Default Demo Login and Authentication](#18-default-demo-login-and-authentication)
19. [Judge Demo Walkthrough (A–I)](#19-judge-demo-walkthrough-ai)
20. [MCP Inspector Setup and Usage](#20-mcp-inspector-setup-and-usage)
21. [API Endpoints and Frontend Routes](#21-api-endpoints-and-frontend-routes)
22. [Testing and Verification](#22-testing-and-verification)
23. [Troubleshooting](#23-troubleshooting)
24. [Security and Configuration Notes](#24-security-and-configuration-notes)
25. [AI Models, APIs, Libraries and Tools Disclosure](#25-ai-models-apis-libraries-and-tools-disclosure)
26. [Documentation References](#26-documentation-references)
27. [Team / Credits](#27-team--credits)

---

## 1. Project Overview

**DukaanMitra** is a full-stack retail operations platform built for neighbourhood Indian kirana stores. Instead of a toy chatbot that hallucinates prices or stock, DukaanMitra pairs **Mithu** (a Gemini-powered conversational agent) with **four real MCP servers** and **transactional PostgreSQL services** so every product lookup, substitution, promotion, bill calculation, FEFO batch deduction, and supplier reorder is grounded in authoritative database state.

---

## 2. Problem Statement

Neighbourhood kirana stores handle hundreds of fast-moving SKUs alongside informal multilingual requests (*"Bhaiya, 2 Maggi, ek doodh, aur woh wala biscuit jo pichli baar liya tha"*), unspoken customer brand preferences, frequent stockouts, near-expiry packaged food losses, and manual supplier follow-ups. Standard LLM chatbots cannot safely run a store because they invent prices, ignore concurrent stock limits, and lack persistent memory or atomic billing.

---

## 3. Our Solution – DukaanMitra and Mithu

- **Natural Language + Strict Grounding:** Gemini (`gemini-3.5-flash-lite`) handles multilingual intent understanding (**English, Hinglish, Hindi, Kannada**) and agent reasoning, while **all** stock checks, prices, GST, promotions, FEFO batch allocations, and checkouts execute deterministically in the backend.
- **Four Isolated MCP Servers:** Inventory, Billing, Customer Memory, and Suppliers are exposed as four separate Streamable HTTP MCP servers (`@modelcontextprotocol/sdk`) inside the backend origin, observable live in the UI and inspectable externally with `@modelcontextprotocol/inspector`.
- **Real-Time Store Operations:** Socket.IO streams Mithu's tokens, live MCP tool calls, shared cart updates, low-stock alerts, and live **Store Agent ↔ Supplier Agent** reorder negotiations.

---

## 4. Quick Start for Judges

### Services That Must Run
1. **PostgreSQL 16** (port `5432`)
2. **Backend API + 4 MCP Servers + Socket.IO** (`http://127.0.0.1:3001`)
3. **Frontend Web App** (`http://localhost:5173`)

### First-Time Launch (Windows PowerShell)
```powershell
git clone <your-repo-url>
cd DukaanMitra
pnpm install
Copy-Item .env.example .env
# Edit .env: set DATABASE_URL and GEMINI_API_KEY
docker compose up -d
pnpm build
pnpm db:migrate
pnpm db:seed
pnpm dev
```

### Subsequent Launches
```powershell
docker compose up -d
pnpm dev
```

### Open & Evaluate
- Open **`http://localhost:5173/assistant`** (auto-signs in as demo store owner **Rajesh Sharma** when `ENABLE_DEMO_AUTH=true`).
- Click **`Reset Judge Demo`** in the top bar of `/assistant` to reset the deterministic demo fixture (Aarav Mehta, `Parle Hide & Seek` out of stock, `Britannia Bourbon` in stock, and realistic near-expiry + future-expiry batches).
- Watch Mithu's live MCP tool calls in **MCP Activity Inspector** immediately below **Shared Cart**.

---

## 5. Key Features

- **Multilingual Conversational Ordering:** Understands English, Hinglish, Hindi (Devanagari), and Kannada, automatically replying in the customer's language and script.
- **Customer Memory & Repeat-Order Recall:** Identifies customers, retrieves purchase history, favourite brands, and last purchased items per category.
- **Smart Product Substitutions:** Detects out-of-stock items and offers in-stock alternatives with real prices, waiting for explicit confirmation.
- **Shared Cart & Atomic Checkout:** Syncs Mithu chat and UI cart controls, calculates integer-paise GST totals, locks `inventory` and `inventory_batches` rows (`FOR UPDATE`), and prevents overselling with idempotency keys.
- **A4 Print & PDF Invoices:** Clean A4 invoice view and downloadable PDF bills (`/api/v1/bills/:id/pdf` via `pdfkit`) showing original price, promotional discount, and total savings.
- **Batch-Level Expiry & FEFO Allocation:** Tracks lot/batch expiry dates (`Asia/Kolkata`), consumes earliest-expiring active stock first (First Expiry, First Out), and excludes expired batches from sellable inventory and offers.
- **Near-Expiry & Slow-Moving Promotions:**
  - **Near-Expiry Clearance** (default 10-day window): locked until regular-price merchandise subtotal reaches `₹200`; automatically unlocks discounted batches and re-locks if items are removed.
  - **Slow-Moving Discounts** (default 30-day sales velocity window): direct sale prices without the `₹200` minimum spend.
- **Low-Stock Detection & Judge-Controlled Live Reorder:** Checkout dropping stock below `10` creates a pending PO (`AWAITING_DEMO_START`); on `/reorder-activity`, judges click **GO – Watch Live Reorder** to watch live Store Agent ↔ Supplier Agent negotiation, partial approvals, and supplier batch expiry import on `/purchase-orders`.
- **Dual MCP Inspection:** In-app Socket.IO **MCP Activity Inspector** on `/assistant` + external `@modelcontextprotocol/inspector` support for all four servers.

---

## 6. Live Demo / Deployment Links

- **Local Development App:** `http://localhost:5173` (no public cloud deployment URL is configured; run locally using the instructions below).

---

## 7. Screenshots and Demo Video

Add final submission assets here before judging:

- **Assistant Chat, Shared Cart Offers & MCP Activity Inspector:** `docs/assets/assistant-mcp-inspector.png` *(placeholder — add screenshot)*
- **Inventory, Batch Expiry & Promotions Panel:** `docs/assets/inventory-batches.png` *(placeholder — add screenshot)*
- **Live Store ↔ Supplier Reorder Activity:** `docs/assets/reorder-activity.png` *(placeholder — add screenshot)*
- **Demo Video (Repository File):** [Watch / Open `./tutorial.mp4`](./tutorial.mp4)

---

## 8. System Architecture

```mermaid
flowchart LR
    U[Customer / Store Owner] -->|HTTP & WebSocket| WEB[React + Vite Frontend<br/>apps/web :5173]
    WEB -->|REST /api/v1/*| API[Fastify Backend Server<br/>apps/api :3001]
    API <-->|Socket.IO Events| WEB

    API --> AGENT[Mithu AI Orchestrator<br/>@google/genai gemini-3.5-flash-lite]
    AGENT <-->|Streamable HTTP + x-mcp-internal-secret| MCPC[McpClientManager<br/>@modelcontextprotocol/sdk]

    MCPC -->|/mcp/inventory| M1[Inventory MCP<br/>10 Tools]
    MCPC -->|/mcp/billing| M2[Billing MCP<br/>8 Tools]
    MCPC -->|/mcp/customers| M3[Customers MCP<br/>9 Tools]
    MCPC -->|/mcp/suppliers| M4[Suppliers MCP<br/>11 Tools]

    M1 --> SVC[Domain Services<br/>Batch FEFO, Promotion, Billing, Supplier, Reorder]
    M2 --> SVC
    M3 --> SVC
    M4 --> SVC

    SVC --> DB[(PostgreSQL 16 + Drizzle ORM<br/>packages/database)]
    SVC --> OBS[McpObservabilityService]
    OBS -->|tool_execution_logs| DB
    OBS -->|agent:tool:start / agent:tool:result| WEB

    DEV[Developer / Judge] -.->|npx @modelcontextprotocol/inspector| M1
    DEV -.-> M2
    DEV -.-> M3
    DEV -.-> M4
```

---

## 9. MCP Architecture

- **Why MCP:** Model Context Protocol decouples LLM reasoning from privileged business operations behind typed, schema-validated tool contracts (`zod` input schemas).
- **Server Isolation & Security:** Four separate `McpServer` instances are mounted under `/mcp/inventory`, `/mcp/billing`, `/mcp/customers`, and `/mcp/suppliers` on `http://127.0.0.1:3001` via `StreamableHTTPServerTransport` (`apps/api/src/mcp/fastify-mount.ts`). Every request requires `x-mcp-internal-secret` matching `SESSION_SECRET` so browsers cannot call MCP tools directly.
- **Discovery & Execution Flow:**
  1. `McpClientManager.connectAll()` (`apps/api/src/mcp/client/manager.ts`) connects over `StreamableHTTPClientTransport` at API startup and calls `client.listTools()` to discover all **38 tools**.
  2. `MithuAgent` converts discovered MCP tool schemas into Gemini function declarations.
  3. When Gemini invokes a tool, `McpClientManager.callTool()` routes it to the owning MCP server, which executes the authoritative PostgreSQL service and returns structured JSON.
  4. `McpObservabilityService.track()` (`apps/api/src/mcp/observability.ts`) logs input/output summaries to `tool_execution_logs` and streams `agent:tool:start` and `agent:tool:result` over Socket.IO to the **MCP Activity Inspector** in `/assistant`.

---

## 10. All Four MCP Servers and Their Tools

### 1. Inventory MCP (`dukaanmitra-inventory-mcp`) — `/mcp/inventory` (`10` tools)
| Tool Name | Purpose |
|---|---|
| `search_products` | Search products by English name, Hindi/Hinglish aliases, brand, or SKU (includes authoritative active promo & expiry info) |
| `get_product_details` | Retrieve full product details, pricing, GST rate, aliases, and stock |
| `check_stock` | Check live availability (`available`, `partially_available`, `unavailable`) |
| `list_low_stock_products` | List products at or below reorder threshold |
| `find_substitutes` | Find in-stock category/configured substitutes with price differences |
| `adjust_inventory` | Authorized stock adjustment with mandatory audit reason |
| `get_inventory_summary` | Aggregate SKU, unit, low-stock, and valuation metrics |
| `get_inventory_by_product_id` | Retrieve inventory record for a specific product UUID |
| `receive_purchase_order_items` | Record PO goods receipt into inventory batches |
| `get_inventory_movements` | Retrieve stock movement ledger for a product |

### 2. Billing MCP (`dukaanmitra-billing-mcp`) — `/mcp/billing` (`8` tools)
| Tool Name | Purpose |
|---|---|
| `get_cart` | Retrieve synchronized shared cart with backend-evaluated promotions |
| `update_cart_item` | Add, set, increment, decrement, or remove cart items |
| `calculate_bill_preview` | Deterministic INR paise subtotal, promo discount, GST, and total preview |
| `create_draft_order` | Create a draft order without deducting stock |
| `finalize_checkout` | Atomic transaction: revalidate promos, lock stock `FOR UPDATE`, allocate FEFO batches, create order & bill |
| `get_bill` | Retrieve persisted bill & line items |
| `get_order_details` | Retrieve order status and line items |
| `void_bill` | Authorized bill voiding with stock restoration |

### 3. Customer Memory MCP (`dukaanmitra-customers-mcp`) — `/mcp/customers` (`9` tools)
| Tool Name | Purpose |
|---|---|
| `search_customers` | Search store customers by name or phone |
| `get_customer_profile` | Load customer profile & aggregate order stats |
| `get_purchase_history` | Retrieve historical purchased items & frequencies |
| `get_recent_purchases` | Fetch recent completed orders and items |
| `get_customer_preferences` | Read saved customer preferences |
| `update_customer_preference` | Save explicit customer preferences |
| `get_last_purchased_product` | Recall most recent matching product/category purchase |
| `get_repeat_order_suggestion` | Suggest repeat order based on actual completed history |
| `get_customer_memory_summary` | Return structured customer memory summary |

### 4. Suppliers MCP (`dukaanmitra-suppliers-mcp`) — `/mcp/suppliers` (`11` tools)
| Tool Name | Purpose |
|---|---|
| `list_suppliers` | List active wholesale suppliers |
| `get_supplier_details` | Read supplier contact & product details |
| `get_supplier_products` | Check products supplied and cost prices |
| `get_supplier_stock_requirements` | Match low-stock items to preferred suppliers |
| `draft_reorder_message` | Draft Hindi/Hinglish/English supplier reorder message |
| `create_purchase_order_draft` | Persist a purchase order draft |
| `get_purchase_order` | Retrieve purchase order & line items |
| `mark_reorder_sent` | Record confirmed reorder dispatch |
| `approve_purchase_order` | Record supplier approval / partial approval + optional batch expiry info |
| `mark_goods_received` | Trigger PO goods receipt into inventory |
| `list_supplier_purchase_orders` | List purchase orders for the store/supplier |

---

## 11. Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, TypeScript 5.7, Vite 6, React Router 7, Tailwind CSS 3, shadcn/ui (Radix Dialog & Dropdown), Lucide React, Motion (`motion`), TanStack Query 5, Zustand 5, React Hook Form, Zod, Recharts, Sonner, Socket.IO Client |
| **Backend** | Node.js (v22+ / verified on v24.16.0), TypeScript, Fastify 5 (`@fastify/cookie`, `@fastify/cors`), Socket.IO 4, Zod, PDFKit, Pino |
| **Database** | PostgreSQL 16 (`docker-compose.yml`), Drizzle ORM 0.39 + `drizzle-kit` 0.30, `postgres` (`postgres.js`), SQL migrations (`0000`–`0007`) |
| **AI & MCP** | `@google/genai` (`gemini-3.5-flash-lite`), `@modelcontextprotocol/sdk`, `@modelcontextprotocol/inspector` (CLI/Web via `npx`) |
| **Testing & Monorepo** | Vitest 3, React Testing Library (`@testing-library/react`, `@testing-library/jest-dom`), jsdom, pnpm workspaces (`pnpm@9.15.0`) |

---

## 12. Complete Project Structure

```text
DukaanMitra/
├── apps/
│   ├── api/
│   │   ├── src/
│   │   │   ├── agent/           # mithu.agent.ts, supplier.agent.ts, language.ts
│   │   │   ├── config/          # env.ts (Zod env validation)
│   │   │   ├── mcp/             # fastify-mount.ts, observability.ts, client/manager.ts, servers/*.mcp.ts
│   │   │   ├── middleware/      # auth.ts (cookie session & role guards)
│   │   │   ├── realtime/        # socket.ts (authenticated Socket.IO rooms)
│   │   │   ├── routes/          # auth, store, inventory, cart, chat, orders, customers, suppliers, promotions, demo, activity, dashboard, sellers, health
│   │   │   ├── services/        # batch.service.ts, promotion.service.ts, billing.service.ts, cart.service.ts, inventory.service.ts, supplier.service.ts, reorder-automation.service.ts, analytics.service.ts, pdf.service.ts, demo-batches.ts
│   │   │   ├── app.ts           # Fastify + MCP + Socket.IO initialization
│   │   │   └── index.ts         # Server entrypoint
│   │   └── tests/               # promotions.test.ts, concurrency.test.ts, upgrade.test.ts, api.test.ts, mcp.test.ts, agent.test.ts, language.test.ts
│   └── web/
│       └── src/
│           ├── components/      # assistant/ (McpInspectorPanel, CartOffersSection, MithuPromoPopup), billing/ (InvoiceCard), inventory/ (PromotionsPanel), layout/, products/, ui/
│           ├── hooks/           # useRealtimeSync.ts
│           ├── pages/           # AssistantPage, InventoryPage, OrdersPage, BillsPage, PurchaseOrdersPage, ReorderActivityPage, OverviewPage, AnalyticsPage, ActivityPage, CustomersPage, SellersPage, SettingsPage, AssistantSettingsPage
│           ├── stores/          # appStore.ts, chatStore.ts
│           └── test/            # Vitest + React Testing Library UI tests
├── packages/
│   ├── database/
│   │   ├── drizzle/             # SQL migrations 0000 through 0007
│   │   └── src/                 # schema/ (core, catalog, commerce, customers, suppliers, platform), migrate.ts, seed.ts
│   └── shared/
│       └── src/                 # money.ts, promotions.ts, schemas.ts, events.ts, units.ts
├── docs/                        # Detailed architecture, MCP contracts, DB design, Demo script, MCP Inspector guide
├── docker-compose.yml           # PostgreSQL 16 Alpine container
├── package.json                 # Root workspace scripts
└── .env.example                 # Environment template
```

---

## 13. Prerequisites

- **Node.js** `>= 22.0.0` (developed/verified on `v24.16.0`)
- **pnpm** `9.15.0`:
  ```powershell
  npm install -g pnpm@9.15.0
  ```
- **Docker Desktop** (for `docker compose up -d` PostgreSQL 16) or a local **PostgreSQL 16** server on port `5432`
- **Google Gemini API Key** (required only for Mithu AI chat & AI agent workflows; deterministic store features and MCP Inspector work without consuming Gemini quota)

---

## 14. Installation and Setup

### Windows PowerShell (Primary)
```powershell
# 1. Clone and enter the repository
git clone <your-repo-url>
cd DukaanMitra

# 2. Install workspace dependencies
pnpm install

# 3. Create .env from template
Copy-Item .env.example .env
# Edit .env to set DATABASE_URL, SESSION_SECRET, and GEMINI_API_KEY

# 4. Start PostgreSQL 16
docker compose up -d

# 5. Build all workspace packages (required so packages/shared and packages/database dist/ exist)
pnpm build

# 6. Apply SQL migrations and seed realistic demo data
pnpm db:migrate
pnpm db:seed
```

### Linux / macOS
```bash
git clone <your-repo-url>
cd DukaanMitra
pnpm install
cp .env.example .env
docker compose up -d
pnpm build
pnpm db:migrate
pnpm db:seed
```

---

## 15. Environment Configuration

Copy `.env.example` to `.env`. Never commit `.env` or real secrets.

| Variable | Required | Default / Placeholder | Purpose |
|---|---|---|---|
| `NODE_ENV` | Yes | `development` | Runtime mode (`development`, `test`, `production`) |
| `PORT` | Yes | `3001` | Fastify API + Socket.IO + MCP port |
| `HOST` | Yes | `127.0.0.1` | API bind address |
| `LOG_LEVEL` | No | `info` | Pino logger level |
| `DATABASE_URL` | **Yes** | `postgresql://postgres:postgres@localhost:5432/dukaanmitra` | PostgreSQL connection string |
| `GEMINI_API_KEY` | **Yes** (for AI) | `your_gemini_api_key_here` | Backend-only Gemini API key |
| `GEMINI_MODEL` | Yes | `gemini-3.5-flash-lite` | Gemini model ID |
| `APP_BASE_URL` | Yes | `http://localhost:5173` | Frontend URL |
| `CORS_ORIGIN` | Yes | `http://localhost:5173` | Allowed CORS origin |
| `API_INTERNAL_ORIGIN` | Yes | `http://127.0.0.1:3001` | Internal origin used by `McpClientManager` |
| `SESSION_SECRET` | **Yes** | `change-this-to-a-long-random-secret-in-production` | Cookie signing secret & `x-mcp-internal-secret` header |
| `ENABLE_DEMO_AUTH` | Yes (local) | `true` | Enables demo login & Judge Demo Reset |
| `DEFAULT_STORE_SLUG` | No | `sharma-kirana` | Default seeded store slug |
| `PEXELS_API_KEY` | No | *(empty)* | Optional product image fallback |
| `UNSPLASH_ACCESS_KEY` | No | *(empty)* | Optional product image fallback |
| `WHATSAPP_CLOUD_API_TOKEN` | No | *(empty)* | Optional WhatsApp Cloud API dispatch |
| `WHATSAPP_PHONE_NUMBER_ID` | No | *(empty)* | Optional WhatsApp phone ID |
| `VITE_API_BASE_URL` | No | *(empty in dev)* | Empty uses Vite `/api` and `/socket.io` proxy |
| `VITE_DEV_PROXY_TARGET` | No | `http://127.0.0.1:3001` | Vite proxy target |

---

## 16. Database Setup, Migrations and Seeding

- Migrations (`packages/database/drizzle/0000`–`0007`) create all core, catalog, batch expiry (`inventory_batches`), promotion (`promotions`), order/bill, customer memory, supplier PO (`purchase_order_items.supplier_batches_json`), and MCP observability tables.
- `pnpm db:migrate` applies pending migrations idempotently.
- `pnpm db:seed` seeds Sharma Kirana & General Store, demo owner/staff users, products with Hindi/Hinglish aliases, suppliers, customers (including Aarav Mehta), substitutions, and initial inventory batches.

---

## 17. Running the Application

Start the shared watch build, API + 4 MCP servers (`:3001`), and React frontend (`:5173`) in one command:
```powershell
pnpm dev
```

Or run them in separate terminals if preferred:
```powershell
# Terminal 1: Shared watch build
pnpm --filter "@dukaanmitra/shared" dev

# Terminal 2: API + 4 MCP Servers + Socket.IO (http://127.0.0.1:3001)
pnpm --filter "@dukaanmitra/api" dev

# Terminal 3: Frontend (http://localhost:5173)
pnpm --filter "@dukaanmitra/web" dev
```

Open **`http://localhost:5173/assistant`** in your browser.

---

## 18. Default Demo Login and Authentication

- In local development (`ENABLE_DEMO_AUTH=true`), opening `http://localhost:5173` automatically signs in as the demo store owner via `POST /api/v1/auth/demo-login`.
- Seeded demo accounts (local dev only):
  - **Store Owner:** `owner@sharmakirana.in` / `Kirana@123`
  - **Store Staff:** `staff@sharmakirana.in` / `Staff@123`
- Authentication uses `httpOnly` signed cookies; Socket.IO connections and API routes validate the session cookie server-side.

---

## 19. Judge Demo Walkthrough (A–I)

Before starting, click **`Reset Judge Demo`** on `/assistant` to reset Aarav Mehta's demo state.

### A. Multilingual Customer Ordering
In the `/assistant` chat composer, try messages in different languages:
- **English:** `"I need 2 Maggi packets and 1 litre milk"`
- **Hinglish:** `"Bhaiya, 2 Maggi, ek doodh, aur woh wala biscuit jo pichli baar liya tha"`
- **Hindi:** `"मुझे दो मैगी और एक लीटर दूध चाहिए।"`
- **Kannada:** `"ನನಗೆ ಎರಡು ಮ್ಯಾಗಿ ಪ್ಯಾಕೆಟ್ ಬೇಕು"`  
Mithu detects the script/language per turn, resolves aliases (`doodh`), and responds in the matching language.

### B. Customer Memory
Look at the **Mithu Memory** panel on the left of `/assistant` (or open `/customers`). It displays Aarav's real PostgreSQL `Last Purchased`, `Last Biscuit` (`Parle Hide & Seek Chocolate Chip Biscuit (100g)`), `Favourite Brands`, and saved preferences.

### C. Inventory & Substitution
When Aarav asks for *"woh wala biscuit jo pichli baar liya tha"*, `Hide & Seek` has `0` stock after Reset Judge Demo. Mithu calls `find_substitutes` on Inventory MCP, offers `Britannia Bourbon Chocolate Biscuit` (`₹20`) or `Good Day`, and waits for customer approval before adding it to the cart.

### D. Shared Cart & Billing
Items added via Mithu chat or the UI product selector sync into **Shared Cart** (top-right). Click **`Checkout Now`** (or confirm via Mithu) to run `finalize_checkout`, generate a GST invoice, and view/print A4 or download PDF on `/bills` or `/orders`.

### E. Near-Expiry Promotions (`₹200` Threshold)
1. Add regular-price items totaling `< ₹200` (e.g., `₹150`) to Shared Cart.
2. Observe the **Special Near-Expiry Offers** banner in Shared Cart: `Add ₹50 more to unlock these deals.` (clearance buttons remain **Locked**).
3. Increase regular items to `₹200` or more → banner switches to **Offers unlocked!** and near-expiry items can be added at their discounted price.
4. Near-expiry discounted items never count toward the `₹200` qualifying subtotal; removing regular items so subtotal drops below `₹200` immediately re-locks the discount.

### F. FEFO Inventory Allocation
Open `/inventory` and click **`Batches (...)`** on a multi-batch product (e.g., `Britannia Marie Gold Biscuit` with a near-expiry Batch A and a future-expiry Batch B). Completing a checkout deducts Batch A first (earliest expiry date), then Batch B. Expired batches (`expiryDate < today` in `Asia/Kolkata`) are flagged `Expired` and excluded from sellable stock and offers.

### G. Automatic Reordering (`< 10` Threshold)
Purchase enough units of an item (e.g., `Maggi` or `Yippee`) in `/assistant` so post-checkout stock drops below `10`. The backend creates a pending Purchase Order with status `AWAITING_DEMO_START` without contacting the supplier yet.

### H. Store Agent ↔ Supplier Agent Live Communication & Batch Expiry Receipt
1. Open **`/reorder-activity`** (`Automatic Reorders` in sidebar).
2. Click **`GO – Watch Live Reorder`** on the pending reorder.
3. Watch the live Store Agent ↔ Supplier Agent negotiation stream (`APPROVED` or `PARTIALLY_APPROVED`).
4. Open **`/purchase-orders`**, select the PO, optionally enter supplier batch numbers and expiry dates per line item, and click **`Record Goods Receipt into Stock`** to create separate `inventory_batches` rows in PostgreSQL.

### I. MCP Activity Inspector
Immediately below **Shared Cart** on `/assistant`, **MCP Activity Inspector** streams live tool calls from `Customer Memory MCP`, `Inventory MCP`, `Billing MCP`, and `Supplier MCP` with status (`Executing` / `Completed` / `Failed`), timestamp, duration (`ms`), and expandable **`Inspect I/O`** JSON arguments & outputs.

---

## 20. MCP Inspector Setup and Usage

With `pnpm dev` (or the API server on `:3001`) running, open a **separate terminal** in the project root:

```powershell
cd "C:\Users\Mohammed issaqh\Coding\Hackathon\DukaanMitra"
npx @modelcontextprotocol/inspector
```

1. Open the `http://localhost:6274/?MCP_PROXY_AUTH_TOKEN=...` URL printed by Inspector.
2. Select **Transport:** `Streamable HTTP`.
3. Enter one of the four local URLs:
   - `http://127.0.0.1:3001/mcp/inventory`
   - `http://127.0.0.1:3001/mcp/billing`
   - `http://127.0.0.1:3001/mcp/customers`
   - `http://127.0.0.1:3001/mcp/suppliers`
4. Add Custom Header: `x-mcp-internal-secret` = your `SESSION_SECRET` value from `.env`.
5. Click **Connect → Tools → List Tools**, then test a safe read-only tool such as `get_inventory_summary` (`{ "storeId": "<store-uuid>" }`) or `list_suppliers`.

See [docs/MCP-INSPECTOR-GUIDE.md](docs/MCP-INSPECTOR-GUIDE.md) for detailed instructions and troubleshooting.

---

## 21. API Endpoints and Frontend Routes

### Frontend Routes (`apps/web/src/App.tsx`)
| Path | Page |
|---|---|
| `/` | Store Overview Dashboard |
| `/assistant` | Mithu AI Assistant, Shared Cart Offers & MCP Activity Inspector |
| `/orders` | Orders & Invoices |
| `/bills` | Bills & A4/PDF Invoices |
| `/customers` | Customers & Shopping Insights |
| `/inventory` | Inventory, Batches & Promotions Management |
| `/purchase-orders` | Purchase Orders, Supplier Approvals & Batch Goods Receipt |
| `/reorder-activity` | Live AI Store ↔ Supplier Reorder Activity |
| `/analytics` | Sales & Revenue Analytics |
| `/activity` | Store & MCP Activity Timeline |
| `/sellers` | Sellers & Staff |
| `/settings` | Store Settings |
| `/assistant-settings` | Assistant & Demo Mode Controls |

### Key Backend Endpoints (`/api/v1/*`)
- **Auth & Store:** `POST /auth/login`, `POST /auth/demo-login`, `GET /auth/me`, `POST /auth/logout`, `GET /store`, `PATCH /store`, `GET /store/overview`
- **Inventory & Batches:** `GET /inventory`, `POST /inventory/products`, `POST /inventory/:productId/adjust`, `GET /inventory/:productId/batches`, `POST /inventory/:productId/batches`, `GET /inventory/:productId/movements`
- **Promotions:** `GET /promotions/offers`, `GET /promotions/insights`, `GET /promotions/campaigns`, `POST /promotions/campaigns`, `PATCH /promotions/campaigns/:id`, `DELETE /promotions/campaigns/:id`
- **Chat & Cart:** `POST /chat/conversations`, `GET /chat/conversations/:id`, `POST /chat/conversations/:id/messages`, `POST /chat/promo-suggestion`, `GET /cart/:conversationId`, `POST /cart/:conversationId/mutate`, `POST /cart/:conversationId/checkout`, `DELETE /cart/:conversationId`
- **Orders & Bills:** `GET /orders`, `GET /orders/:id`, `GET /bills`, `GET /bills/:id`, `GET /bills/:id/pdf`, `POST /bills/:id/mark-paid`
- **Suppliers & Reorders:** `GET /suppliers`, `GET /suppliers/purchase-orders`, `POST /suppliers/purchase-orders`, `POST /suppliers/purchase-orders/:id/approve`, `POST /suppliers/purchase-orders/:id/receive`, `POST /suppliers/purchase-orders/:id/start-demo`
- **Activity, Analytics & Demo:** `GET /activity/mcp`, `GET /activity`, `GET /dashboard`, `GET /dashboard/insights`, `POST /demo/reset`, `POST /demo/reset-customer`

---

## 22. Testing and Verification

```powershell
# Typecheck all workspace packages
pnpm typecheck

# Build all packages
pnpm build

# Run shared unit tests (money, dates, schemas)
pnpm --filter "@dukaanmitra/shared" test

# Run frontend unit & integration tests (Vitest + React Testing Library)
pnpm --filter "@dukaanmitra/web" test

# Run deterministic backend promotion, FEFO & supplier batch tests (zero Gemini calls)
pnpm --filter "@dukaanmitra/api" exec vitest run --no-file-parallelism tests/promotions.test.ts
```

> **Gemini Quota Note:** `apps/api/tests/agent.test.ts` and `language.test.ts` invoke the live Gemini API. Run them selectively only when `GEMINI_API_KEY` quota is available.

---

## 23. Troubleshooting

| Symptom | Cause & Fix |
|---|---|
| `SyntaxError: ... '@dukaanmitra/shared' does not provide an export named ...` | `packages/shared/dist` is stale. Run `pnpm --filter "@dukaanmitra/shared" build` (or `pnpm build`). |
| `ETIMEDOUT` or connection refused on `127.0.0.1:5432` | PostgreSQL is not running. Run `docker compose up -d` or start your local PostgreSQL 16 service and verify `DATABASE_URL` in `.env`. |
| `Invalid environment configuration` on API startup | Missing required `.env` values (`DATABASE_URL`, `GEMINI_API_KEY`). Copy `.env.example` to `.env`. |
| `403 Direct external access to MCP endpoints is not permitted` | In `@modelcontextprotocol/inspector`, add custom header `x-mcp-internal-secret` set to `SESSION_SECRET` from `.env`. |
| Port `3001` or `5173` already in use (`EADDRINUSE`) | Stop the existing Node process occupying the port or update `PORT` / `VITE_DEV_PROXY_TARGET`. |
| Gemini `429` / quota exhausted errors | Promotions, FEFO, cart checkout, and MCP Inspector work without Gemini; Mithu promo refresh falls back to curated local English copy. |
| Socket.IO disconnected in header | Ensure `apps/api` is running on `127.0.0.1:3001` and `VITE_DEV_PROXY_TARGET` matches it. |

---

## 24. Security and Configuration Notes

- `GEMINI_API_KEY`, `DATABASE_URL`, and `SESSION_SECRET` remain strictly backend-only and are never exposed to React (`VITE_*` contains only safe public config).
- `/mcp/*` endpoints reject unauthenticated browser requests lacking `x-mcp-internal-secret`.
- All monetary values are computed in integer paise (`pricePaise`, `taxPaise`, `promoSavingsPaise`) on the backend; frontend totals are display-only and revalidated at checkout.

---

## 25. AI Models, APIs, Libraries and Tools Disclosure

- **AI Model & SDK:** Google Gemini API (`gemini-3.5-flash-lite`) via `@google/genai` (used via free-tier / promotional hackathon API key for natural-language conversation and agent reasoning; all pricing, GST, FEFO batch allocation, promotions, and checkout are deterministic backend logic).
- **MCP Tooling:** Official `@modelcontextprotocol/sdk` and `@modelcontextprotocol/inspector`.
- **Open-Source Frameworks:** React, Vite, Tailwind CSS, Radix UI / shadcn/ui, Lucide React, Motion, TanStack Query, Zustand, React Hook Form, Zod, Recharts, Sonner, Fastify, Socket.IO, Drizzle ORM, PostgreSQL 16, PDFKit, Pino, Vitest, React Testing Library.
- **External Optional Services:** Open Food Facts API (open product image lookup, no key required), Pexels / Unsplash / WhatsApp Cloud API (optional keys in `.env`).
- **AI Coding Assistants:** AI coding assistant (Antigravity / Gemini) was used during development for scaffolding, refactoring, documentation, and verification.

---

## 26. Documentation References

- [Architecture](docs/ARCHITECTURE.md)
- [Database Design](docs/DATABASE_DESIGN.md)
- [MCP Contracts](docs/MCP_CONTRACTS.md)
- [MCP Inspector Guide](docs/MCP-INSPECTOR-GUIDE.md)
- [Socket.IO Events](docs/SOCKET_EVENTS.md)
- [Judge Demo Script](docs/DEMO_SCRIPT.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Final Readiness](docs/FINAL_READINESS.md)

---

## 27. Team / Credits

- Built for **Problem Statement 3 – Kirana Store Agent** *(add team member names and roles here before submission)*.
