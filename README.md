# Hidayah Cookies

Single-owner mobile-first web application for **Hidayah Cookies**, replacing WhatsApp chat notes and paper notebooks to track orders, dough batches (*uli doh*), finished-goods stock, monthly expenses, profit, and Power BI Excel exports on **Cloudflare Workers + D1 + Cloudflare Access**.

## Features

1. **Authentication & D1 Schema:** Cloudflare Access JWT verification (email OTP, 30-day session) with optional `CF_ACCESS_OWNER_EMAIL` lock and local development bypass (`DEV_USER_EMAIL`).
2. **Products & Recipes:** Fixed selling price per *balang*, *balang* yield per 1 *uli doh*, ingredient names, and RM ingredient cost per *uli* (with live per-*balang* cost and gross margin preview).
3. **Orders & Walk-In Sales:** Multi-product orders, automatic price fill with per-order price overrides (without mutating catalog prices), walk-in *"Jualan terus"* support, and pickup vs. delivery tracking (customer charge vs. real courier cost such as Lalamove).
4. **Order Status Workflow & Filters:** *Baru → Dalam proses → Siap → Selesai / Dibatalkan* with search, month, and status filters.
5. **Payment & Deposit Tracking:** Tracks `unpaid`, `deposit`, and `paid` with exact RM `amount_paid` and remaining balance.
6. **Production (*Uli Doh*) & Planner:** Suggests *uli* counts (rounded up) for active orders and logs dough batches into finished-goods stock while snapshotting monthly ingredient costs.
7. **Finished-Goods Stock & Adjustments:** Deducts stock automatically on *Selesai* (allowing negative stock with a non-blocking warning), restores stock if cancelled/reopened, and records manual adjustments (`breakage`, `gift`, `sample`, `correction`).
8. **Monthly Expenses:** Per-staff monthly salaries (with 1-click *Copy Last Month*) and monthly utility bills.
9. **Monthly Dashboard & Profit:** Filtered by month (`YYYY-MM`):
   $$\text{Monthly Profit} = \text{Money Received} - (\text{Ingredient Cost} + \text{Utilities} + \text{Staff Cost} + \text{Real Delivery Cost})$$
10. **Power BI Excel Export:** One-click `.xlsx` download containing full historical data across 6 sheets (`Orders`, `Order Items`, `Products`, `Production`, `Stock Adjustments`, `Expenses`).
11. **Mobile & Bazaar Quick-Sale UX:** Thumb-friendly mobile bottom navigation bar, 1-tap **+ Bazaar Sale** counter modal (*Jualan terus* + *Selesai* + *Paid*), and tap-to-WhatsApp customer phone links.

---

## Local Development

1. Copy `.dev.vars.example` to `.dev.vars`:
   ```bash
   cp .dev.vars.example .dev.vars
   ```
2. Install dependencies and apply local D1 migrations:
   ```bash
   npm install
   npm run db:migrate:local
   ```
3. Start the local Cloudflare Worker (`http://localhost:8787`) and Vite dev server (`http://localhost:5173`):
   ```bash
   npm run dev:worker
   npm run dev
   ```
4. Run verification checks:
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```

---

## Production Deployment (Cloudflare Workers + D1 + Access)

### 1. Create the Production D1 Database
```bash
npx wrangler login
npm run db:create
```
Copy the returned `database_id` into `wrangler.jsonc` under `d1_databases[0].database_id`, then apply the schema to production:
```bash
npm run db:migrate:remote
```

### 2. Deploy the Worker
```bash
npm run deploy
```

### 3. Configure Cloudflare Access (Email OTP · 30-Day Session)
1. Open **Cloudflare Zero Trust** → **Access** → **Applications** → **Add an application** → **Self-hosted**.
2. Set **Application domain** to your Worker domain (e.g., `hidayah-cookies.<your-subdomain>.workers.dev` or custom domain) and **Session Duration** to **1 month (30 days)**.
3. Under **Authentication**, enable **One-time PIN** (sends login code to email).
4. Add an **Allow** policy:
   - **Include** → **Emails** → `<owner-email@example.com>`
5. Copy the **Application Audience (AUD) Tag** and your Zero Trust **Team Domain** (`<team-name>.cloudflareaccess.com`), then set the Worker secrets:
   ```bash
   npx wrangler secret put CF_ACCESS_TEAM_DOMAIN
   npx wrangler secret put CF_ACCESS_AUD
   npx wrangler secret put CF_ACCESS_OWNER_EMAIL
   ```
   *(Once `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` are set, local dev bypass is automatically disabled and every `/api/*` request except `/api/health` requires a valid Cloudflare Access JWT.)*
