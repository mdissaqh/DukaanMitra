# Project Brief — DukaanMitra & Mithu

## 1. Problem Statement

Neighbourhood kirana stores in India handle hundreds of informal, high-frequency customer interactions every day in English, Hindi, and Hinglish. Customers rarely use exact SKU names — they say:

> *"Bhaiya, 2 Maggi, ek doodh, aur woh wala biscuit jo pichli baar liya tha."*

Store owners juggle:
- Remembering regular customers' preferred brands and pack sizes.
- Checking shelf availability and suggesting substitutes when items run out.
- Calculating accurate bills (including GST and discounts) without mistakes.
- Tracking low-stock items and messaging wholesalers/suppliers on time.

**DukaanMitra** solves this with **Mithu**, an AI store assistant backed by deterministic PostgreSQL transactions and four specialized Model Context Protocol (MCP) servers.

---

## 2. Target Users

1. **Kirana Store Owner / Manager (Primary Operator)**
   - Uses the DukaanMitra web cockpit on desktop or mobile to monitor live customer chats, confirm/override orders, manage inventory, inspect bills, and send supplier reorder drafts.
2. **Neighbourhood Customer (Simulated / Interactive Chat Channel)**
   - Chats with Mithu in English, Hindi, or Hinglish via the WhatsApp-style customer chat simulator (and extensible to real messaging webhooks).

---

## 3. Mithu's Personality & Guardrails

Mithu feels like a warm, witty, dependable neighbourhood shop assistant who remembers regulars and keeps conversations crisp and WhatsApp-friendly.

### Configurable Personality Modes
Store owners can switch Mithu's mode per store or conversation:
- **Charming (Default)**: Warm, playful, lightly witty and respectfully flirty in a cute, lighthearted neighbourhood way (e.g., *"Arre Sharma ji, aapka favourite Parle-G Gold aur 2 Maggi ready kar diya hai — bas ek 'haan' bol do, turant pack kar deta hoon!"*).
- **Friendly**: Cheerful, helpful, conversational Hinglish without playful teasing.
- **Professional**: Crisp, polite, business-focused responses ideal for formal B2B or sensitive situations.

### Strict Behavioral Guardrails
- **Zero inappropriate remarks**: Never make sexual comments, excessive flirting, or unwanted familiarity.
- **Sensitivity-aware**: Automatically drop playful jokes during complaints, billing disputes, or sensitive situations.
- **No hallucinated numbers**: Mithu never invents prices, stock counts, or bill totals — every figure comes from MCP tools backed by PostgreSQL.
- **Consent before commitment**: Never silently substitute an unavailable product and never finalize an order/deduct stock without explicit customer confirmation.

---

## 4. UI/UX Design Vision

DukaanMitra is designed as a commercial-grade SaaS product with a **Warm Neighbourhood-Commerce** identity:
- **Palette & Surfaces**: Warm ivory/parchment backgrounds, deep espresso/charcoal typography, saffron/amber primary accents, cardamom-green success states, terracotta/coral low-stock alerts.
- **Typography**: Clean geometric sans for UI & Hindi/Hinglish readability paired with tabular monospace numerals for prices (`₹`), quantities, and SKUs.
- **Pages & Navigation**:
  1. **Command Center (`/`)**: Live KPIs, Recharts revenue & stock-health charts, low-stock alerts, and a real-time MCP tool activity feed.
  2. **Mithu Chat & Orders (`/chat`)**: Split-pane WhatsApp-style customer simulator + live AI streaming + inline MCP tool execution pills + interactive order confirmation & substitution cards.
  3. **Inventory (`/inventory`)**: Searchable/filterable SKU table, Hindi alias tags, stock levels, low-stock thresholds, restock & manual adjustment drawers, and substitute mappings.
  4. **Orders & Billing (`/orders`)**: Order lifecycle tracking (`draft` → `awaiting_confirmation` → `confirmed` → `fulfilled`), deterministic bill breakdown (subtotal, GST, discount, total), and payment status (`paid` / `unpaid` / `udhaar`).
  5. **Customers & Memory (`/customers`)**: Customer directory, purchase history, and Mithu's remembered preferences/usual items (`customer_memories`).
  6. **Suppliers & Reorders (`/suppliers`)**: Supplier directory, low-stock reorder suggestions, and AI-drafted WhatsApp reorder messages ready to review and copy/send.
  7. **Settings (`/settings`)**: Store profile, Mithu personality mode (`Charming` / `Friendly` / `Professional`), and system health/MCP server status.
