# Judge Demonstration Script — DukaanMitra & Mithu

Use this 3-minute live demo flow to showcase DukaanMitra's real MCP architecture, Gemini `gemini-3.5-flash-lite` Hinglish agent, deterministic PostgreSQL billing, and Socket.IO real-time updates.

---

## 1. Setup & Login (20 seconds)

1. Start PostgreSQL, backend (`:3001`), and frontend (`:5173`):
   ```bash
   pnpm dev
   ```
2. Open `http://localhost:5173` and click **Demo Owner** (`Rajesh Sharma`).
3. Notice the **Realtime Live** indicator in the top bar (authenticated Socket.IO connection).

---

## 2. Reset Judge Demo State (15 seconds)

1. Navigate to **AI Assistant** (`/assistant`).
2. Click **Reset Judge Demo** in the top-right.
   - Selects **Aarav Mehta** (`+919899001122`).
   - Ensures **Parle Hide & Seek Chocolate Chip Biscuit** (`₹30`) is at **0 stock**.
   - Ensures **Britannia Bourbon Chocolate Biscuit** (`₹20`) is in stock (`25` packets) and linked as a substitute.
   - Ensures **Maggi 2-Minute Masala Noodles** (`₹14`, `48` packets) and **Amul Taaza Toned Milk** (`₹27`, `32` packs) are in stock.

---

## 3. Live Hinglish Order & Substitution (60 seconds)

1. Click the first quick prompt (or type):
   > *"Bhaiya, 2 Maggi, ek doodh, aur woh wala biscuit jo pichli baar liya tha."*
2. **Watch the Live MCP Activity Inspector (Right Pane)**:
   - `Customer Memory MCP` → `get_last_purchased_product` (resolves *"woh wala biscuit"* to **Hide & Seek**).
   - `Inventory MCP` → `search_products` & `check_stock` (confirms Maggi & Milk are available, Hide & Seek is `0`).
   - `Inventory MCP` → `find_substitutes` (finds **Britannia Bourbon** at `₹20`).
3. Mithu replies in warm, charming Hinglish, remembering Hide & Seek and offering **Bourbon (₹20)** without deducting stock yet.

---

## 4. Confirmation & Atomic Checkout (45 seconds)

1. Click **Confirm (UPI)** or type:
   > *"Haan, Bourbon daal do aur UPI se order confirm kar do."*
2. **Watch the MCP Activity Inspector**:
   - `Billing MCP` → `calculate_bill_preview` (deterministic integer-paise math).
   - `Billing MCP` → `finalize_checkout` (single PostgreSQL transaction with `FOR UPDATE` stock lock, bill creation, and customer history update).
3. **Zero Page Refresh**:
   - Toast notification announces the generated `BILL-...`.
   - Switch to **Inventory**, **Bills**, **Customers**, and **Overview** — all stock counts, revenue charts, customer history, and activity timelines are already updated via Socket.IO!

---

## 5. Supplier Reorder Automation (30 seconds)

1. Navigate to **Suppliers** (`/suppliers`).
2. Click **Draft Reorder** on any low-stock item (e.g., *Harvest Gold White Bread*, *Tata Sampann Toor Dal*, or *Hide & Seek*).
3. Edit the generated Hinglish WhatsApp draft if desired, click **Copy Message**, or **Confirm & Mark Sent**.
