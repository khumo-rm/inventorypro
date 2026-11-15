# 2. Repair plan and acceptance gates

**Gate state:** every initial gate is unverified/blocked in this pack. Reuse a historical pass only after confirming its relevant inputs match the current implementation. Never convert unknown to passed because a screen renders.

| Gate | Priority | Work | Acceptance evidence | Depends on |
|---|---|---|---|---|
| G01 | P0 | Establish primary source and repository scope | Owner-selected version; current commit/tree identity; both variants mapped; no lost changes | — |
| G02 | P0 | Restore reproducible local runtime | Node 24 in actual commands; dependencies per lock; cwd and Git issue classified separately | G01 |
| G03 | P0 | Reconcile configuration and intended Clerk app | Required values effective without printing them; same development app; working disposable DB; loader checked | G01, G02 |
| G04 | P0 | Align frontend adapter with real API | Canonical routes; method/endpoint/error/revision mapping; explicit demo/live selection | G01, G03 |
| G05 | P0 | Verify staff identity and permission boundaries | Real development sign-in plus server token validation; correct manager/store assignments; denial cases | G03, G04 |
| G06 | P0 | Revalidate migrations and database invariants | Fresh + rerun + existing-data upgrade; isolated integration suite; current tests execute | G02, G03, G04 |
| G07 | P0 | Prove one complete browser checkout | Two contexts/devices, real API/DB/Clerk, approval, receipt and stock exactly once | G04, G05, G06 |
| G08 | P1 | Verify scanner, UX and accessibility | Physical phone HTTPS scan; manual fallback; keyboard/focus/zoom/mobile; failure recovery | G04 |
| G09 | P0 | Run reproducible CI for release candidate | Actual workflow URL/run ID, matching revision; meaningful nonzero tests; no production credentials | G02, G04, G06 |
| G10 | P0 | Prepare staging and store operations | Restorable backups, migration/rollback plan, monitoring, access and till/stock reconciliation rehearsal | G07, G09 |
| G11 | P0 | Decide pilot readiness | Current evidence for G01–G10; approved decisions; critical findings resolved; owner/store acceptance | G07, G08, G09, G10 |
| G12 | P1 | Decide broader release | Pilot outcomes, capacity/support and payment/POS decisions; production-specific verification | G11 |

P0 identifies work needed before the intended pilot; it does not label every item a discovered code defect. A blocking implementation or policy decision should be described precisely.

## Pass A: establish the actual project (G01–G04)

- Preserve both versions and existing uncommitted work. No blind ZIP extraction over the current folder.
- Inspect repository instructions, current manifests/locks, routes, adapters, schema, tests and setup scripts before changing code.
- Make a source map: Claude file/function → Copilot counterpart → keep/merge/replace proposal → regression coverage.
- Decide whether source is ready to integrate or only a UI demo. Identify the payment-status authority and browser-to-server path.
- Check effective configuration without showing values. Inspect duplicates, inherited environment, wrong cwd, `.txt` suffixes, environment precedence, selected Clerk instance and optional JWT verification settings.
- Do not keep re-running init, pulling keys from a wrong application, or asking for approval to the identical failing operation.
- If an explicit agent denial exists, respect it and document user-run verification separately. If an ordinary local failure exists, diagnose and repair within authority. Do not declare a sandbox cause from an exit code alone.

**Deliverable:** version/connection map; smallest compatible repair; current source identity; first session report.

## Pass B: correctness and access (G05–G06)

Use synthetic data and development Clerk identities. Do not reuse destructive database-test fixtures for the manual browser session. A locally named test database alone is not a complete isolation guarantee; confirm connection target and reset scope before destructive tests.

Required database/API coverage:

1. Catalog/barcode lookup has correct business/store context; unknown/disabled products handled.
2. Missing, invalid, expired or wrong-instance staff tokens fail safely; assigned/unassigned stores and manager-only actions enforced.
3. A customer cannot approve another basket or use staff-only operations. Staff lookup must not expose customer ownership credentials.
4. Expiry deadline and token rotation invalidate old codes. Reissuing a code follows an explicit lifecycle.
5. Price/availability reductions and staff corrections require approval of the exact current revision. Intentional customer edits alone are not mislabeled as unexpected changes.
6. Duplicate/concurrent completion creates one sale and one stock movement per relevant item; no oversell of the last unit.
7. Transaction failure leaves no partial sale, receipt, stock change or completion marker.
8. Decimal money, tax and discounts reconcile across basket, server, sale and receipt using agreed rounding.
9. Test cleanup can run repeatedly. Rerun integration tests to expose cleanup defects, not as routine redundant validation.
10. Fresh migrations, rerun idempotence and upgrading representative old synthetic data succeed. No historical production migration is rewritten without a migration strategy.

Reported fixes to explicitly protect: PostgreSQL parameter integer cast, missing-store test fixture, correction/approval semantics, cleanup ordering, zero-quantity unavailable line snapshots, stale store/session writes and stale QR images.

## Pass C: one complete real workflow (G07–G08)

- Start documented services; wait for readiness; keep them alive through the test.
- Guest customer in one browser context; authenticated staff in another. Prefer a phone plus staff laptop to detect localStorage-only assumptions.
- Select store → scan/manual product → quantity edit/removal → refresh → checkout QR/code.
- Staff signs in → retrieves same basket → changes quantity → customer reviews difference and approves → staff confirms simulated existing-till payment.
- Verify final receipt, sale rows, audit identity and stock. Retry completion; verify unchanged effects.
- Verify refresh/reconnect, expiration, reissued code, out-of-stock item and late material revision between approval and payment.
- No real money is moved in this rehearsal. A supervised live pilot needs a separately agreed operating/payment process.
- On a physical phone use a secure context supported by the browser; desktop localhost camera behavior is not proof that a LAN HTTP phone URL can scan.
- Verify keyboard-only navigation, accessible names, visible focus, dialog focus return, 200% text zoom, reduced motion and narrow-screen layout. State actual tools/devices checked; do not infer accessibility from component tests alone.

## Documented command coverage

Run these only where current manifests actually declare them. Repository instructions take precedence. Select relevant coverage, reconcile existing results, then run outstanding checks:

```powershell
node --version
npm --version
npm test
npm run lint
npm run build
npm --prefix api test
npm --prefix api run build
npm --prefix api run test:integration
git diff --check
```

`npm ci` and `npm --prefix api ci` are dependency preparation when needed, not routine prerequisites to every test. `npm --prefix api run migrate` requires confirming a safe intended database. `git diff --check` failure because Git is inaccessible must be recorded separately from application failures.

A command exiting 0 with skipped/zero relevant tests is not adequate evidence. Browser tests mocked at the network layer do not verify the backend. UI success alone does not verify persisted stock or money.

## Pass D: CI, staging and pilot decision (G09–G12)

- Workflow pins intended Node/PostgreSQL versions, installs from locks, applies migrations and executes meaningful tests. Report real run links; a YAML file is not a CI pass.
- Do not weaken local destructive-test safeguards merely to accept CI service names. Configure a guarded isolated CI database through a reviewed mechanism.
- If Vercel/Render/Neon are selected, verify browser entry URLs, SPA deep links, API CORS, Clerk production/development separation, TLS, migration startup and database access. Configure only authorized environments.
- Test backup restoration on isolated data. Document migration compatibility and rollback/forward-fix; rolling back a frontend alone may not reverse database effects.
- Define support contact, logging/redaction, expected uptime, expiry display, lost-device/retry recovery, and incident handling.
- Reconcile physical stock, app sales and the actual till. Document who can correct, refund or restock and how the action is audited.
- Pilot scope must say whether returns are handled in this app or through an agreed external procedure. No invented refund/payment integration.
- AI gives an evidence-based recommendation: ready for owner review / blocked / changes needed. Owner and pilot store approve operational acceptance. No automatic deployment, merging or real payment processing is authorized by this pack.
