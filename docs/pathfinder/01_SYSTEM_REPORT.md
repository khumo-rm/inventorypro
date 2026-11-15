# 1. System report: purpose, stack, integrations and design

## Product goal

InventoryPro helps a business manage its catalog and stock. The companion scan-and-go experience lets a customer scan while shopping, review a basket, and present one checkout code. Staff retrieve the basket and confirm payment at the existing till, reducing repeated item entry where the store's process supports it.

**Checkout speed must be measured.** Without POS integration, staff may still need to enter line items or totals into the till. A fast basket handoff does not by itself guarantee a faster complete checkout.

## Evidence labels

- **Observed artifact:** directly present in the supplied files, which may predate the latest project.
- **Reported:** described by Copilot, Claude, or the owner; not independently reproduced here.
- **Proposed:** recommended target or decision, not an implemented feature.
- **Unverified:** current behavior lacks matching execution evidence.

### Stack and connections

| Layer | Technology / role | Evidence and limits |
|---|---|---|
| Customer/staff/manager frontend | React 19, TypeScript, Vite | Observed in supplied root manifest; current source absent |
| Visual components | CSS and lucide-react icons | Observed dependency; actual layouts reported, not visually audited here |
| Runtime/package manager | Node 24 target, npm, package-lock | Target reported; terminal also showed Node 22.13.1; standardize actual processes |
| Staff identity | @clerk/react 6.17.8 | Observed dependency range; exact current lockfile must be checked |
| API token verification | Reported @clerk/backend 3.24.0 custom verifyToken implementation | Report says this is NOT @clerk/fastify; inspect actual imports and requirements |
| Backend | TypeScript Fastify API | Reported; no current api/package.json available here |
| Shared persistence | PostgreSQL; local test cluster reported as version 18 | Reported integration passes, current Windows execution not accessible |
| Browser demo persistence | localStorage demo adapter | Reported Claude version; only same-browser storage, not shared inventory |
| Retail barcode scanning | Native BarcodeDetector with fallback | Claude reports zxing-wasm; Copilot earlier reports @zxing/browser; select actual implementation by source |
| Checkout-code image | qrcode package and opaque token | Reported; an image generator does not create trusted checkout state |
| Frontend testing | Vitest, Testing Library, jsdom | Observed in manifest; prior tests inspected; newest tests unavailable |
| Lint/type/build | Oxlint, TypeScript project build, Vite | Observed scripts; current results reported only |
| Browser testing | Playwright/manual browser checks | Reported mocked catalog check; full real Clerk/browser flow unverified |
| Automation | GitHub Actions | Workflow reportedly added; no successful run evidenced |
| Suggested hosting | Vercel frontend, Render API, Neon PostgreSQL | Previously recommended; not confirmed connected or deployed |
| Payments/POS | Existing till with manual staff confirmation | Proposed MVP/report describes it; no payment provider or POS connected |
| Delivery tools | Copilot, Claude, Clerk CLI, agent skills | Development aids; not application runtime dependencies unless source says otherwise |

Exact versions beyond observed manifests are intentionally not asserted. Two agents may have different installed packages and working trees.

## Intended architecture

```mermaid
flowchart LR
    Customer[Customer phone: guest /shop] --> Client[Typed HTTP API client]
    Staff[Staff browser: authenticated checkout] --> Client
    Manager[Manager inventory dashboard] --> Client
    Staff --> Clerk[Clerk development / production identity]
    Manager --> Clerk
    Clerk -. Session token .-> Client
    Client --> API[Fastify: validation, permissions, totals]
    API --> DB[(PostgreSQL: catalog, sessions, sales, stock, audit)]
    API -. Verify staff identity .-> Clerk
    Staff -. Separate payment process .-> Till[Existing till]
    Demo[Explicit demo adapter] --> Local[(Browser localStorage)]
```

Solid arrows describe the proposed real application. Actual connection status must be demonstrated. The till has no implied automated connection. The demo adapter is an alternative mode, not the production database.

### Authority boundaries

- Clerk identifies a staff member. PostgreSQL membership and store assignments authorize actions in the reported design.
- The backend owns prices, totals, stock availability, basket revisions and completion status.
- Guest baskets still need server-enforced ownership, e.g. an appropriate session or opaque capability. Inspect the existing mechanism; do not invent a new one without need.
- The customer basket, staff lookup code and final receipt have different access and lifecycle needs. Possessing a checkout code must not automatically authorize customer approval or staff operations.
- A six-character convenience code needs expiry, rate limits and collision-safe generation. Its alphabet, entropy, lookup scope and attack controls require verification.
- QR contents identify a session; the server decides what that session means. Payment status in a QR or browser state is not authoritative.
- localStorage cannot enforce staff permissions, atomic shared sales, or cross-device inventory consistency.

## Reported experiences

### Customer

Store choice → barcode camera/manual lookup → quantity changes/removal → basket summary → checkout code → review material server changes → receipt after completion.

Reported UX includes persistence, scan feedback, expiry countdown, code refresh and stale-image handling. Unknown barcodes, denied camera access, storage failure, network failure and changed availability must have visible recovery actions. Before payment use “basket summary”; after successful completion use “receipt”.

### Staff

Real Clerk sign-in → business/store assignment → scan/type lookup code → basket review/corrections → customer approval if required → record existing-till payment confirmation → receipt retrieval.

The latest report says a sign-in form and a distinct “not provisioned yet” state were added to StaffCheckout.tsx. Its regression test was reportedly added but could not run after Node EPERM. These changes need execution evidence.

### Manager

Products/SKUs/barcodes, stock per store, reorder thresholds, settings, staff assignments, CSV export and migration review. Search and quick edits should remain efficient. Source reports mention two dashboard variants; confirm whether both are needed.

### Routes to reconcile

Claude reports `/checkout`; Copilot reports `/staff/checkout`. Inspect main.tsx/router, select a canonical route, and document any safe alias. Do not create a duplicate checkout implementation. `/shop` must remain guest-accessible without mounting Clerk or loading staff-only dependencies.

## Data and lifecycle requirements

Reported files include `001_initial_schema.sql` and `002_scan_and_go.sql`. Confirm actual tables, constraints, migrations and upgrade behavior before changes.

Required concepts: business, store, staff membership/assignment, product, barcode, store stock, checkout session, revision, line snapshots, customer approval, sale, sale items, stock movement and audit event. Receipt data can be derived from immutable sale data; a separate receipt table is not automatically necessary.

A useful conceptual state model is:

```mermaid
stateDiagram-v2
    [*] --> Basket
    Basket --> Ready: server validates and creates checkout code
    Ready --> ApprovalRequired: staff correction or material server change
    ApprovalRequired --> Ready: owner approves current revision
    Ready --> Completed: authorized staff confirmation + atomic sale
    Ready --> Expired: deadline reached
    ApprovalRequired --> Expired: deadline reached
    Basket --> Cancelled
    Ready --> Cancelled
    ApprovalRequired --> Cancelled
    Expired --> Ready: explicitly issue fresh valid session/code
    Completed --> [*]
```

This diagram is proposed semantics, not a statement of actual enum names. Verify whether refreshing creates a new session or rotates a token. A normal customer quantity edit is intentional, but revalidation may reveal a price/availability change that needs a new approval. Approval must never survive a material later revision.

Completion must atomically write one sale, its items, stock deductions, audit records and checkout state. Duplicate/concurrent requests must not duplicate effects. Stock checks before completion are not stock reservations. Do not trust a UI calculation to enforce stock or prevent overselling.

Money must use exact decimal/fixed-point handling appropriate to the selected currency, including tax and discount rounding rules. The original README describes decimal prices and per-currency precision; do not force two-decimal cents for every currency without confirming requirements.

## Configuration and integration map

| Setting / resource | Location / responsibility | Required evidence |
|---|---|---|
| VITE_CLERK_PUBLISHABLE_KEY | Frontend .env.local; public development key | Correct intended instance, frontend loads actual config |
| VITE_API_BASE_URL | Frontend .env.local | Real API URL, correct client/adaptor selected |
| CLERK_SECRET_KEY | Server api/.env or deployment environment | Same intended Clerk development application; never browser-exposed |
| CLERK_JWT_KEY | Optional reported server verifier input | Check whether a stale value overrides/changes verification behavior |
| DATABASE_URL | Server configuration | Working disposable development database, no template credentials |
| TEST_DATABASE_URL | Database test runner | Test-only isolated database, destructive-test guardrails |
| FRONTEND_ORIGIN | API CORS/configuration | Exact chosen frontend scheme/host/port, permitted headers/preflight |
| PORT | API config | Expected local API port, readiness and browser client agree |
| Node executable / cwd | Both terminals and test/build processes | Actual Node 24 used, file resolution demonstrated |

The latest source report says dotenv/config already loads in config.ts/database.ts. Earlier environment-loading advice was a hypothesis; do not add a second loader automatically. Confirm import order, process working directory, Vite envDir/mode files and inherited variables before editing startup.

Use one documented local origin, currently proposed `http://localhost:5173`, with API `http://localhost:4000`. `127.0.0.1:5174` is a different origin. PostgreSQL `127.0.0.1:55432` is a database endpoint, not an HTTP page. These ports are local conventions, not production requirements.

## Critical findings and tradeoffs

1. **Version identity:** A frontend demo and a real backend report cannot be combined by summing tests. Select one primary checkout; integrate compatible code through a reviewed diff.
2. **Clerk mismatch:** An unintended “Scan to gp” application was created. Intended application: `app_3KvQpoGjdTVHjdHR8bms4VqvXSr` (“Scan to go”). Do not delete or switch applications without confirming current use and affected users.
3. **Parent repository scope:** CLI linkage appears to use a broad parent `.git`. Determine scope before relinking; sibling projects may share it. Do not delete `.git`, reinitialize, or alter global Git config as a shortcut.
4. **Placeholder checks:** A broad string heuristic can misclassify a real value. Presence/prefix checks do not authenticate it. Never print secrets; use minimal redacted runtime outcomes.
5. **Windows/agent split:** Node EPERM, Git errors, socket 10013 and CDP timeout are distinct failures. Manual PostgreSQL success does not prove the agent has access. Record exact context; no broad sandbox/firewall disabling.
6. **Manual till reconciliation:** Define who takes payment, records its reference and handles correction/refund. Avoid deducting stock both here and again through an independently integrated POS.
7. **Physical goods:** Scanning a basket does not prove every physical item was scanned. A store-approved verification procedure and staff correction path are needed; no claim of automatic theft prevention.
8. **Source review is not execution:** The new sign-in and provisioning-state tests remain outstanding. Earlier database passes do not validate later frontend edits or a different database schema.

## Creative options, pending decisions

| Option | Benefit | Constraint / suggested timing |
|---|---|---|
| Guided first-store pilot with a small catalog | Exposes real bottlenecks cheaply | Synthetic rehearsal before customer sales; proposed first release |
| Short code beside QR | Helps staff without a working camera | Rate-limit lookups and verify store scope; retain QR path |
| Clear timeline: basket → review → awaiting payment → receipt | Reduces confusion and premature exit | Must reflect server status, not just screen navigation |
| Staff comparison view of corrected basket | Makes re-approval understandable | Show actual changes and revised total; accessible on both devices |
| Optional cashier spot-check workflow | Supports store confidence | Store-owned operating policy; avoid unjustified automation |
| Self-hosted fonts and on-demand scanner loading | Reduces third-party requests and startup weight | Measure installed implementation before changes |
| POS integration after process validation | Can remove duplicate till entry | Requires provider contract, reconciliation and ownership of stock updates |

## Success measures

Before pilot set target values with the owner: total checkout time including till entry, staff corrections per basket, scan success by device, successful checkout/retry rate, stock reconciliation differences, and customer/staff usability feedback. Do not collect unnecessary customer identity or analytics in guest shopping.
