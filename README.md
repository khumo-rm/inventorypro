# InventoryPro

A React + TypeScript + Vite inventory dashboard with a guest **scan-and-go** checkout flow. Shared catalog, checkout, and sales data live in a TypeScript Fastify API backed by PostgreSQL. Staff sign in through Clerk.

> **MVP notice:** Payment is *confirmed manually by staff at the existing till*. There is no payment-provider or POS verification, and no returns or reporting yet. See [Limitations](#limitations-before-live-use).

## Contents

- [Features](#features)
- [Implementation status](#implementation-status)
- [Limitations before live use](#limitations-before-live-use)
- [Quick start](#quick-start)
- [Environment variables](#environment-variables)
- [Local Clerk development sign-in](#local-clerk-development-sign-in)
- [First business and manager setup](#first-business-and-manager-setup)
- [Deploy](#deploy)
- [API and data notes](#api-and-data-notes)
- [Testing and verification](#testing-and-verification)
- [Roadmap](#roadmap)

## Features

### Two modes

| Mode | When it applies | What you get |
| --- | --- | --- |
| **Demo** | `VITE_CLERK_PUBLISHABLE_KEY` is not set | The original localStorage dashboard: product create/edit, unique SKUs, search and filters, stock adjustment, reorder points, stock value, CSV export. A visible banner marks it as demo data. Data stays in the current browser and is not shared. **Never use it for live operations.** |
| **Live** | Clerk and API environment variables are configured | Business- and store-scoped shared inventory with API-enforced manager and checkout-staff permissions. No demo catalog is ever silently substituted for live data. |

If saved browser inventory is malformed or fails validation, demo mode preserves the stored value and disables editing instead of replacing it with sample data.

### Shared inventory (live mode)

- Unique internal SKUs, plus a separate optional retail barcode.
- Per-store, whole-number stock.
- Manager-configured discounts.
- Audit and stock-movement records for every product and stock change.
- Business currency and tax-inclusive/exclusive settings (no defaults for currency or tax).
- Managers can grant or revoke Clerk user access and assign checkout staff to stores.

### Guest scan-and-go (`/shop`)

- Guests pick a store, scan retail barcodes with the camera (ZXing) or enter them manually, and edit a basket saved in browser localStorage. No Clerk provider is mounted on guest routes.
- Estimated totals use the store's currency, tax mode/rate, and product discounts. The API revalidates totals, current prices, and stock at checkout.
- Checkout codes are opaque, server-issued HMAC tokens that identify a **basket, not a payment**. They expire after 15 minutes and are invalidated whenever the basket revision changes.

### Staff checkout (`/staff/checkout`)

Authorized staff can:

1. Retrieve a basket by its checkout code.
2. Review server-side changes and correct quantities.
3. Obtain customer approval for any revised basket.
4. Manually confirm that payment occurred at the existing till.
5. Complete the sale.

Completion is a single PostgreSQL transaction covering the sale, sale items, stock deductions, stock movements, audit events, and checkout status. It is idempotent: repeating completion returns the same receipt and never creates a second sale.

### Legacy browser import

A manager-only flow for moving demo/browser data into a live business:

1. Preview with SKU/barcode duplicate and input validation.
2. Automatic JSON backup download.
3. Real-inventory confirmation, then a second manager confirmation to import.

The API revalidates inside a transaction. The browser copy is retained, and demo rows are never imported without manager acknowledgement.

## Implementation status

| Feature | Status |
| --- | --- |
| Guest shopping at `/shop` | Implemented. Separate customer route using the public store/catalog API; no staff sign-in. |
| Camera scanning / manual barcode entry | Implemented. Camera denial or failure leaves manual entry available; the camera stops when its panel closes. |
| Basket editing and persistence | Implemented per store in localStorage, with server sync for active checkout sessions. A saved basket stays viewable if the catalog service is down. |
| Checkout QR and 15-minute expiry | Implemented with database-backed expiry, revision checks, and token invalidation after basket changes. |
| Staff retrieval and payment confirmation | Implemented for Clerk staff assigned to the selected business/store. Revised baskets need customer approval for that revision. |
| Receipts and inventory deductions | Implemented in PostgreSQL. Transactional and idempotent; the receipt is returned only after successful completion. |
| Returns, reporting, POS/payment-provider integration | **Not implemented.** |

Live-sales confirmation is recorded in settings; the customer and staff flows require the configured API and a migrated PostgreSQL database.

## Limitations before live use

- **No payment verification.** The MVP only records staff confirmation that payment was made at the store's existing till. It does not process payments, receive till callbacks, verify provider transactions, or reconcile automatically.
- **QR is not proof of payment** and does not prevent theft.
- **No stock reservation.** Availability is checked when a checkout is created and rechecked before completion. Concurrent completions deduct stock conditionally inside the sale transaction; a competing checkout is rejected or revised for customer approval.
- **No returns or sales reporting.**

Before live use, configure and test a trusted payment/POS verification integration, reconciliation procedures, operational authorization, backups, and monitoring.

## Quick start

**Requirements:** Node.js 24 LTS (`.nvmrc` selects it) and npm, plus a reachable PostgreSQL database for the API. Node 24 is the common supported baseline for the locked toolchain (Vitest 5.0.x needs Node 22.12+/24+; jsdom 29.1.1 needs 22.13+/24+).

**Frontend** (from the repository root):

```powershell
npm ci
npm run dev
```

For local Clerk sign-in, copy `.env.example` to `.env.local` in the repository root and add your development publishable key. Vite loads it when started from the root.

**API:**

```powershell
Set-Location api
Copy-Item .env.example .env
npm ci
npm run migrate   # applies all numbered migrations
npm run dev
```

The API loads `api/.env` through `dotenv/config` when npm scripts run from `api/`. Hosted runtimes supply configuration through their environment, so no `.env` file is needed in production.

Useful routes: `/` (dashboard), `/shop` (guest shopping), `/staff/checkout` (staff checkout), and `GET /health` on the API.

## Environment variables

Never commit `.env` files or secrets. The `.env.example` files hold placeholders only; `.env.local` and `api/.env` are git-ignored.

**Frontend** (root `.env.example`):

| Variable | Purpose |
| --- | --- |
| `VITE_CLERK_PUBLISHABLE_KEY` | Clerk publishable key. When absent, the frontend stays in labelled demo mode. |
| `VITE_API_BASE_URL` | Base URL of the deployed API, no trailing slash. |

**API** (`api/.env.example`):

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | `development`, `test`, or `production`. Production enables verified TLS for PostgreSQL. |
| `PORT` | HTTP port. Render supplies this at runtime. |
| `DATABASE_URL` | PostgreSQL URL. Use a disposable local database for development and Neon only for hosted deployments. |
| `CLERK_SECRET_KEY` | Clerk server secret for verifying staff session tokens. Never expose it as a `VITE_` variable. |
| `CLERK_JWT_KEY` | *Optional.* Clerk JWT public key (PEM). When set, signatures are verified against it instead of fetching the instance key. Server-side only. |
| `FRONTEND_ORIGIN` | Exact frontend origin allowed by CORS, e.g. your Vercel production URL. |

Keep development and production Clerk keys, databases, and origins separate.

## Local Clerk development sign-in

Use a **Clerk development instance**, never a production application or keys.

1. **Create the instance.** In the Clerk Dashboard, create a development application, enable **Email address** and **Password** (or another method supported by `<SignIn>`), and create separate manager and checkout-staff test users.
2. **Copy keys locally.** From **API Keys**, copy the development publishable and secret keys directly into local env files. Don't paste them into chat or source files, and don't use a `VITE_` prefix for anything except the publishable key.
3. **Frontend config.** In the root `.env.local`, set `VITE_CLERK_PUBLISHABLE_KEY` and `VITE_API_BASE_URL=http://localhost:4000`.
4. **API config.** In `api/.env`, set `CLERK_SECRET_KEY`, set `DATABASE_URL` to the separate browser-test database, and keep `FRONTEND_ORIGIN=http://localhost:5173`. Leave `CLERK_JWT_KEY` unset for this test; `verifyToken` uses the secret-key configuration.
5. **Allowed origin.** Add `http://localhost:5173` in the Clerk instance's origin settings if required. The API's CORS origin must match it exactly.
6. **Start both services** (API on `:4000`, frontend on `:5173`) and confirm `http://localhost:4000/health` returns `{"status":"ok"}`.
7. **Provision users.** Copy each test user's Clerk `user_...` ID. Run the [manager-provisioning SQL](#first-business-and-manager-setup) against the local database, sign in at `/` as that manager, then use **Staff access** to add the checkout-staff user ID with role **Checkout staff** and an explicit store assignment.

**How auth works:** the frontend uses `@clerk/react` (`ClerkProvider`, `<SignIn>`, `useAuth().getToken()`). The API verifies the bearer token with `@clerk/backend`'s `verifyToken`, then independently looks up the Clerk subject in `staff_memberships` and `staff_store_assignments` on every protected request. A signed-in user without a membership and store assignment is not authorized, and client-supplied role labels are never trusted. `/shop` is chosen before the Clerk provider mounts and stays a guest route.

## First business and manager setup

1. Create a Clerk application and the initial manager user.
2. Point `DATABASE_URL` at a disposable local database (development) or a Neon database (hosted).
3. From `api/`, run `npm run migrate`.
4. Replace the three placeholder values below and run the SQL **once** against that database (`psql` locally, Neon SQL editor when hosted). It creates a business, its first store, the manager membership, and the store assignment.

```sql
WITH new_business AS (
  INSERT INTO businesses (name) VALUES ('<BUSINESS_NAME>') RETURNING id
),
new_store AS (
  INSERT INTO stores (business_id, name)
  SELECT id, '<STORE_NAME>' FROM new_business
  RETURNING business_id, id
),
new_manager AS (
  INSERT INTO staff_memberships (business_id, clerk_user_id, role)
  SELECT business_id, '<CLERK_USER_ID>', 'manager' FROM new_store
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

**Store access rules**

- Managers and checkout staff can access only the stores explicitly assigned to their membership.
- Managers can assign staff only to stores they can access.
- **Upgrading an existing deployment:** add one `staff_store_assignments` row per store each person may access *before* enabling the updated API. Existing memberships are not automatically granted access to every store.

## Deploy

### Frontend on Vercel

1. Import the repository using its root directory.
2. Set `VITE_CLERK_PUBLISHABLE_KEY` and `VITE_API_BASE_URL` for each environment, then deploy the Vite app.
3. Add the Vercel origin to Clerk's allowed origins and use the same origin as the API's `FRONTEND_ORIGIN`.

### API on Render

| Setting | Value |
| --- | --- |
| Root directory | `api/` |
| Build command | `npm ci && npm run build` |
| Pre-deploy command | `npm run migrate` |
| Start command | `npm start` |
| Health check path | `/health` |
| Environment | `NODE_ENV=production`, `DATABASE_URL`, `CLERK_SECRET_KEY`, `FRONTEND_ORIGIN` (Render supplies `PORT`) |

Use a Neon connection URL and verify connectivity from Render before enabling staff access. Run migrations against the intended Neon database before pointing the frontend at the new API.

## API and data notes

- **Public:** `GET /health`, plus guest store/catalog and customer-session APIs (public catalog data and an unguessable customer session token).
- **Staff routes** require a valid Clerk bearer token and assigned business/store headers. The API checks the business, store assignment, and role itself; browser-supplied identifiers are never authorization.
- **Manager only:** inventory/catalog administration, settings, staff access, and browser imports.
- **Managers and assigned checkout staff:** checkout retrieval, corrections, and completion.
- **Prices** are non-negative decimals (up to four fractional digits), not cents. Once a business sets its currency, product and imported prices are validated to that currency's standard precision. The API calculates prices and taxes as PostgreSQL `numeric`; the browser uses integer minor units for basket previews.
- **Tokens:** the checkout token travels in a request header (never a URL), and only its hash is stored. The customer session token is a separate bearer capability for refresh, edits, approval, cancellation, and receipt retrieval.
- **Schema** covers business/store isolation, product-barcode mappings, staff assignments, location stock, movements, audit events, expiring checkout sessions and revisions, sales, and itemized receipts.

## Testing and verification

Basic local checks:

```powershell
npm test
npm run lint
npm run build
npm --prefix api run build
npm --prefix api test
```

### API integration tests

These run against a real PostgreSQL database with locally generated signing identities. They exercise the API's Clerk JWT verification cryptographically but are **not** tokens from a real Clerk instance. The suite refuses remote hosts and database names that don't contain `test`, forces the API pool onto `TEST_DATABASE_URL`, and never calls production services. Use a dedicated local cluster and keep browser-flow data in a separate database (e.g. `inventorypro_browser_dev`).

```powershell
npm --prefix api run migrate
$env:TEST_DATABASE_URL = "postgresql://postgres:<local-password>@127.0.0.1:5432/inventorypro_api_test"
npm --prefix api run test:integration
```

Do **not** put `TEST_DATABASE_URL` in `api/.env`; the browser-facing API must stay on its own development database.

**Covered:** catalog/barcode lookup, code expiry and revision invalidation, staff corrections and customer approval, stale and cross-customer approval, unauthorized and cross-business access, duplicate completion, concurrent last-item sales, rollback, stock movements, sale audit records, and receipts. The camera-permission failure is covered by a browser-component test.

**Not covered:** physical camera hardware, a real Clerk development instance, a browser connected to the real API, and any real till, payment provider, POS, returns, or sales reporting.

### CI

The GitHub Actions workflow runs the frontend checks and the API integration suite against a disposable PostgreSQL service on Node 24. A successful run is required before treating CI as verified.

## Roadmap

1. **Shared catalog, barcode mapping, backend, InventoryPro integration:** implemented. Provider setup and live database verification remain.
2. **Customer barcode scanning, basket editing, checkout QR:** implemented.
3. **Staff retrieval, revised-basket approval, till-payment confirmation, atomic stock deduction, receipts:** implemented. Integration tests must pass against a disposable PostgreSQL service before this flow is considered verified.
4. **Returns, sales reporting, optional payment-provider/POS integration:** planned.
