# InventoryPro

InventoryPro is a React + TypeScript + Vite inventory dashboard with a guest scan-and-go flow. Shared catalog, checkout, and sales data use a TypeScript Fastify API and PostgreSQL; authorized staff sign in through Clerk.

## Current capabilities

- Demo mode preserves the original local dashboard: product create/edit, unique SKUs, search and filters, stock adjustment, reorder points, stock value, and CSV export. A visible banner marks demo/local data; do not use this mode for live operations.
- If saved browser inventory is malformed or fails validation, the demo dashboard preserves the stored value and disables editing rather than replacing it with sample data.
- With Clerk and API environment variables configured, the dashboard uses business- and store-scoped shared inventory. The API enforces manager and checkout-staff permissions.
- Shared products have unique internal SKUs and separate optional retail barcode, per-store whole-number stock, manager-configured discounts, and audit/stock-movement records for product and stock changes.
- Managers can set business currency and tax-inclusive or tax-exclusive settings. Live-sales confirmation is recorded, but the sale flow is not implemented yet.
- Managers can grant/revoke Clerk user access and assign checkout staff to stores.
- Legacy browser inventory has an explicit manager-only import preview, SKU/barcode duplicate and input validation, an automatic JSON backup download, a real-inventory confirmation, and a second manager confirmation to import. The browser copy is retained. Demo rows are never imported without manager acknowledgement.
- Guests can shop at `/shop`, select a store, scan retail barcodes with the camera or enter them manually, and edit a basket saved in browser storage. Guest routes do not mount Clerk.
- The customer UI shows catalog-based estimated totals using the selected store's currency, tax mode/rate, and configured product discounts. Checkout totals, current prices, and stock are revalidated by the API.
- Checkout codes are opaque server-issued HMAC tokens, expire after 15 minutes, and are invalidated on basket revision changes. They identify baskets, not payment.
- Authorized staff can retrieve a basket at `/staff/checkout`, review server-side changes, correct quantities, and complete a sale only after customer approval of any revised basket and explicit manual confirmation of payment at the existing till.
- Sale, sale items, stock deductions, stock movements, audit events, and completed checkout status are committed in one PostgreSQL transaction. Repeating completion returns the same receipt; it cannot create a second sale for that checkout.
- Stock is not reserved while a customer shops. Availability is checked when a checkout is created and rechecked before completion.

The shared schema includes business and store isolation, product/barcode mappings, staff assignments, location stock, movements, audit events, expiring checkout sessions and revisions, sales, and itemized receipts. Number-valued prices and taxes are calculated as PostgreSQL numeric values; the browser uses integer minor-unit calculations for basket previews.

## Scan-and-go implementation status

| Feature | Current status |
| --- | --- |
| Guest shopping at `/shop` | Implemented as a separate customer route using the public store/catalog API; it does not require staff sign-in. |
| Camera scanning or manual barcode entry | Implemented with ZXing camera scanning and manual entry. Camera denial/failure leaves the manual path available; the camera is stopped when its panel closes. |
| Basket editing and persistence | Implemented per store in browser localStorage, with server synchronization for active checkout sessions. The saved basket remains viewable if the catalog service is unavailable. |
| Checkout QR and 15-minute expiry | Implemented with opaque server-issued QR tokens, database-backed expiry, revision checks, and token invalidation after basket changes. |
| Staff basket retrieval and payment confirmation | Implemented at `/staff/checkout` for Clerk staff assigned to the selected business/store. Revised baskets require customer approval for that revision. Payment is explicitly confirmed by staff as having occurred at the existing till; there is no integrated payment-provider verification. |
| Receipts and sale inventory deductions | Implemented in PostgreSQL. Completion is transactional and idempotent; the receipt is returned only after successful completion. |
| Returns, reporting, POS/payment-provider integration | Not implemented. |

The customer UI and staff flow require the configured API and a migrated PostgreSQL database. No demo catalog is silently substituted for live data. The QR code is a basket identifier, not proof of payment or theft prevention.

## Demo mode

Without `VITE_CLERK_PUBLISHABLE_KEY`, the app displays the original localStorage dashboard and a demo-mode warning. Data in this mode is stored only in the current browser and is not shared. Do not treat its sample catalog as business inventory. If importing legacy browser data into a live business, review the generated backup and preview and explicitly confirm that the records are real.

## Local development

Requires Node.js 24 LTS (24.x) and npm. The locked toolchain includes Vitest 5.0.x, which requires Node 22.12+ or 24+, and jsdom 29.1.1, which requires Node 22.13+ or 24+. Node 24 is selected as the common supported LTS baseline. `.nvmrc` selects Node 24.

Frontend:

```powershell
npm install
npm run dev
```

API:

```powershell
Set-Location api
Copy-Item .env.example .env
npm ci
npm run migrate
npm run dev
```

From the repository root, install frontend dependencies with `npm ci`. For local Clerk sign-in, copy `.env.example` to `.env.local` in the repository root and enter the development publishable key there. Vite loads `.env.local` when started from the repository root. The API requires a reachable PostgreSQL database and a Clerk secret key. Its `dotenv/config` import loads `api/.env` when the API npm scripts run from the API package directory; migrations and development startup use that same loader. Hosted runtimes provide configuration through their environment, so a local `.env` file is not required in production. Apply all numbered migrations with `npm run migrate` from `api/` before starting the API. Visit `/shop` for guest shopping and `/staff/checkout` for staff checkout.

### Local Clerk development sign-in

Use a **Clerk development instance**, not a production Clerk application or production keys:

1. In the Clerk Dashboard, create an application for local development. Under its sign-in settings, enable **Email address** and **Password** (or another method supported by Clerk's `<SignIn>` component) and create separate manager and checkout-staff test users.
2. In the instance's **API Keys** settings, copy the development publishable key and secret key. Enter them directly into local environment files; do not paste either key into chat, source files, or a `VITE_` variable other than the publishable key.
3. Copy the root `.env.example` to `.env.local`. Set `VITE_CLERK_PUBLISHABLE_KEY` to the development publishable key and `VITE_API_BASE_URL=http://localhost:4000`.
4. Copy `api/.env.example` to `api/.env`. Set `CLERK_SECRET_KEY` to the development secret key, `DATABASE_URL` to the separate browser-test database, and leave `FRONTEND_ORIGIN=http://localhost:5173`. Do not configure `CLERK_JWT_KEY` for this test; the backend `verifyToken` call uses Clerk's secret-key configuration.
5. Add `http://localhost:5173` as an allowed frontend origin in the Clerk development instance if its domain/origin settings require it. The API's CORS allow-origin must remain exactly `http://localhost:5173`, matching Vite's default URL.
6. Start the API at `http://localhost:4000` and frontend at `http://localhost:5173`. Confirm `http://localhost:4000/health` returns `{"status":"ok"}`.
7. Copy each test user's Clerk `user_...` ID from the development instance. Run the manager-provisioning SQL below against the local browser-test database (for example, in a `psql` session connected to `DATABASE_URL`) to create the initial manager membership and explicitly assign its store. Sign in at `/` as that manager, then use **Staff access** to add the checkout-staff user ID with role **Checkout staff** and the same explicit store assignment. Do not use client-supplied role labels as proof of authorization.

The frontend uses `@clerk/react`'s `ClerkProvider`, `<SignIn>`, and `useAuth().getToken()`. The API verifies the bearer token with `@clerk/backend`'s `verifyToken` and `CLERK_SECRET_KEY`; it then independently looks up the Clerk subject in `staff_memberships` and `staff_store_assignments` for each protected request. A signed-in user without a database membership or store assignment is not authorized. `/shop` is selected before the Clerk provider is mounted and remains a guest route.

## Environment variables

Frontend variables are in the root `.env.example`:

| Variable | Purpose |
| --- | --- |
| `VITE_CLERK_PUBLISHABLE_KEY` | Clerk publishable key. When absent, the frontend stays in explicitly labelled demo mode. |
| `VITE_API_BASE_URL` | Base URL for the deployed API, without a trailing slash. |

API variables are in `api/.env.example`:

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | `development`, `test`, or `production`; production enables verified TLS for PostgreSQL. |
| `PORT` | HTTP port; Render supplies this at runtime. |
| `DATABASE_URL` | Server-side PostgreSQL connection URL. Use the disposable local browser-test database for local development and Neon only for hosted deployments. |
| `CLERK_SECRET_KEY` | Clerk server secret used to verify staff session tokens. Never expose it as a `VITE_` variable. |
| `CLERK_JWT_KEY` | Optional server-side Clerk JWT public key in PEM format. When set, token signatures are verified against this key instead of fetching the instance key. Never expose it to the browser. |
| `FRONTEND_ORIGIN` | Exact frontend origin allowed by API CORS, such as the Vercel production URL. |

Do not commit `.env` files or secrets. `.env.example` files contain placeholders only. The project ignores `.env.local` and `api/.env`.

## First business and manager setup

1. Create a Clerk application and create the initial manager user.
2. For local development, set the API's `DATABASE_URL` to a disposable local database. For hosted deployments, create a Neon PostgreSQL database and set `DATABASE_URL` on the server.
3. From `api/`, run `npm run migrate`.
4. Replace the three example values and run the following once against that same database to create a business, its first store, and the manager membership. For local development, use `psql` connected to `DATABASE_URL`; for a hosted Neon database, use the Neon SQL editor.

```sql
WITH new_business AS (
  INSERT INTO businesses (name) VALUES ('RKM.inc') RETURNING id
),
new_store AS (
  INSERT INTO stores (business_id, name)
  SELECT id, 'RKM.inc' FROM new_business
  RETURNING business_id, id
),
new_manager AS (
  INSERT INTO staff_memberships (business_id, clerk_user_id, role)
  SELECT business_id, 'user_3LJYBPIh4GuUyFRYKpzncT1GW3Z', 'manager' FROM new_store
  RETURNING business_id, id AS membership_id
),
new_assignment AS (
  INSERT INTO staff_store_assignments (business_id, membership_id, store_id)
  SELECT new_store.business_id, new_manager.membership_id, new_store.id
  FROM new_store JOIN new_manager USING (business_id)
  RETURNING business_id
)
SELECT new_store.business_id, new_store.id AS store_id
FROM new_store JOIN new_manager USING (business_id)
JOIN new_assignment USING (business_id);
```

Managers and checkout staff can access only the stores explicitly assigned to their membership. Managers can assign staff only to stores they can access. The API verifies Clerk tokens and independently checks the requested business, store assignment, and role; identifiers supplied by the browser are never treated as authorization.

For an existing staff membership, add one `staff_store_assignments` row per store the person may access before enabling the updated API. Existing memberships are not automatically granted access to every store.

## Deploy

### Vercel frontend

- Import the repository and use its root directory.
- Configure `VITE_CLERK_PUBLISHABLE_KEY` and `VITE_API_BASE_URL` in Vercel for each environment, then deploy the Vite app.
- Add the Vercel origin to Clerk's allowed origins and set the same production origin as the API's `FRONTEND_ORIGIN`.

### Render API

- Create a Node web service with `api/` as its root directory.
- Build command: `npm ci && npm run build`
- Pre-deploy command: `npm run migrate`
- Start command: `npm start`
- Health check path: `/health`
- Configure `NODE_ENV=production`, `DATABASE_URL`, `CLERK_SECRET_KEY`, and `FRONTEND_ORIGIN` in Render. Render supplies `PORT`.
- Use a Neon connection URL and verify database connectivity from Render before enabling staff access.

Run migrations against the intended Neon database before directing the frontend to the new API. Keep development and production Clerk keys, databases, and origins separate.

## API and data notes

- `GET /health` is a non-authenticated service check.
- Staff API routes require a valid Clerk bearer token and assigned business/store headers. Inventory/catalog administration, settings, staff access, and browser imports require the manager role; checkout retrieval, corrections, and completion allow managers and assigned checkout staff. Guest store/catalog and customer-session APIs use public catalog data and an unguessable customer session token.
- Prices are stored as non-negative decimal amounts (up to four fractional digits), not assumed cents. Once a business sets its currency, product and imported prices are validated against that currency's standard decimal precision. Currency and tax rate/mode are business settings, with no currency or tax defaults.
- The local import flow is explicit and non-destructive: it backs up browser JSON, previews validation and duplicates, requires a manager's real-inventory acknowledgement, and the API revalidates in a transaction before inserting. Existing browser data is not deleted.
- Customer baskets are guest sessions. The checkout token is sent in a request header, not a URL; only its hash is stored. The customer session token is a separate bearer capability used for refresh, edits, approval, cancellation, and receipt retrieval.
- Checkout sessions do not reserve stock. Concurrent completion attempts conditionally deduct stock inside the sale transaction; a competing checkout is rejected or revised for customer approval.

## Payment and checkout status

The MVP records staff confirmation that payment was made through the store's existing till. It does not process a payment method, receive a till callback, verify a payment-provider transaction, or provide automated reconciliation. A QR alone is never treated as payment proof. Before live use, configure/test a trusted payment or POS verification integration, reconciliation procedures, operational authorization, backups, and monitoring. Returns are also not implemented.

## Planned delivery

1. Shared catalog, barcode mapping, backend, and InventoryPro integration — implemented; provider setup and live database verification remain.
2. Customer barcode scanning, basket editing, and checkout QR generation — implemented.
3. Staff basket retrieval, revised-basket customer approval, till-payment confirmation, atomic stock deduction, and receipts — implemented; PostgreSQL integration tests must run against a disposable test service before this flow is considered verified.
4. Returns, sales reporting, and optional payment-provider/POS integration — planned.

## Verify

The CI workflow is configured to run the frontend checks and the API integration suite against a disposable PostgreSQL service using Node 24. A successful GitHub Actions run is required before treating CI as verified. For the basic local checks:

```powershell
npm test
npm run lint
npm run build
npm --prefix api run build
npm --prefix api test
```

Route and transaction tests use a real PostgreSQL database and locally generated signing identities. Those identities exercise the API's Clerk JWT verification cryptographically, but they are not accounts or tokens issued by a real Clerk development instance. The integration suite refuses remote hosts and database names without `test`, and forces the API pool to use `TEST_DATABASE_URL`; it does not call production services. For additional safety, use a dedicated local cluster and never point either URL at production. Keep browser-flow data in a separate database (for example, `inventorypro_browser_dev`). Create a throwaway integration database named with `test` (for example, `inventorypro_api_test`), set `TEST_DATABASE_URL` to its localhost URL for the test command, then run:

```powershell
npm --prefix api run migrate
$env:TEST_DATABASE_URL = "postgresql://postgres:<local-password>@127.0.0.1:5432/inventorypro_api_test"
npm --prefix api run test:integration
```

The integration test process uses `TEST_DATABASE_URL` for its API pool. Do not put that URL in `api/.env`; the running browser API must remain pointed at its separate development database. The integration suite covers catalog/barcode lookup, code expiry and revision invalidation, staff corrections and customer approval, stale/cross-customer approval, unauthorized/cross-business access, duplicate completion, concurrent last-item sales, rollback, stock movements, sale audit records, and receipts. The camera-permission failure is exercised in a browser-component test; actual physical camera hardware, a real Clerk development instance, and a browser connected to the real API are not verified by these tests. A real till/payment provider, POS, returns, and sales reporting remain outside this MVP.
#   i n v e n t o r y p r o  
 