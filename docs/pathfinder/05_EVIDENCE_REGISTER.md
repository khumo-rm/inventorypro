# 5. Evidence register and limitations

## Classification

**OBSERVED:** inspected available artifact or executed check here. **REPORTED:** supplied agent/owner statement. **PROPOSED:** intended design/repair. **UNKNOWN:** no adequate evidence. These labels do not imply that reported work is false; they prevent accidental promotion of a statement into an observed pass.

## Available evidence

| ID | Evidence | Class | What it establishes / limit |
|---|---|---|---|
| E01 | Supplied root package.json and package-lock.json | OBSERVED | React/TypeScript/Vite/Clerk frontend toolchain; manifests agree; not the latest complete project |
| E02 | Supplied README, tsconfigs, HTML, lint config, App.test.tsx and favicon | OBSERVED | Historical intent/config and specific test contents; no complete src/api source |
| E03 | Connected checkout 4a77f122587d0e951355826abfde9dfdbc9cdeec | OBSERVED | Checkout contains README.md and InventoryPro.zip; ZIP contains only a README, not latest app |
| E04 | Local Node environment-loading reproduction, 19 October | OBSERVED | Without explicit loading .env variable unavailable at import; with --env-file available; relative cwd matters; not current API behavior |
| E05 | Copilot backend report: 26 frontend, 6 API unit, 9 PostgreSQL integration tests; Node 24.22.0, PostgreSQL 18 | REPORTED | Valuable historical pass claims; latest source/runtime/fixtures not available to reproduce |
| E06 | Claude ZIP report: 81 tests including scanner and 22 adapter/backend-labeled tests | REPORTED | Separate frontend/demo version; do not add to E05 or infer PostgreSQL verification |
| E07 | Clerk CLI log: new unintended app created; relink to intended app answered No | REPORTED terminal output | Explains likely instance mismatch; current app/key selection still requires safe confirmation |
| E08 | Skills installer log: eight Clerk skills plus find-skills installed | REPORTED terminal output | Installation reported; not proof of agent discovery, reading or runtime app checks |
| E09 | Terminal Node 22.13.1; skills requires >=22.20.0 | REPORTED terminal output | Runtime incompatibility warning; switch intended actual processes to Node 24 |
| E10 | Latest source review: dotenv loader, custom verifier, provider isolation, token forwarding and DB permissions | REPORTED | Supersedes treating missing loader as established bug; inspect code before any loader replacement |
| E11 | Staff sign-in form and provisioning-state component test added | REPORTED | New change has not been executed in reported environment; editor diagnostics are not a test pass |
| E12 | Latest key check: frontend resembles development key, backend appears to match placeholder marker | REPORTED | Open configuration concern; heuristic validity unknown; do not assert all configuration absent |
| E13 | Node EPERM, Git access errors, browser CDP timeout, earlier socket/log errors | REPORTED | Multiple local/tool failures; not proof of one common cause; no current runtime validation |
| E14 | Owner selected manual PostgreSQL success | REPORTED | Manual host connectivity reported; not independently captured or transferable to agent context |
| E15 | Official reference URLs in 06_REFERENCES.md | OBSERVED retrieval | Documentation references available; not proof application implements them |

No actual latest backend package manifest, full application source, screenshots, browser trace, CI run URL or current test result artifacts were supplied here. No new production integration or code review has been performed by creating this pack.

## What is superseded or still unresolved

- “Clerk is configured in the dashboard” does not establish correct application keys in the current local process.
- Earlier “all env files missing” statements are historical; latest reports say files exist. Preserve chronology.
- Broad placeholder string detection can produce false positives. Do not repeatedly block from a heuristic alone without inspecting effective configuration safely and attempting the authorized runtime path.
- The documented custom verifier does not automatically need every environment variable from the Fastify plugin quickstart. SDK/version differences matter.
- Prior frontend mocked-catalog checks did not exercise real API, Clerk, phone camera or PostgreSQL transactions.
- Reported test passes before subsequent edits are not a pass for those edits. Unchanged unaffected results may be reused after input reconciliation.
- No clean CI run is evidenced. No pilot acceptance or shipping approval is evidenced.

## Evidence collection by the next AI

Create dated entries such as `E16`, with gate ID, full revision, working-tree hashes, runtime/configuration/fixture identity and redacted results. Store logs/screenshots only when safe. For externally run commands, attach sanitized observed output and label who ran them. Keep unresolved failures visible after fixes by linking follow-up evidence rather than rewriting history.

The machine ledger begins with empty current evidence arrays because none of these historical artifacts establishes all acceptance criteria on the selected current source. Each gate links to background evidence separately.

## Current-session evidence (2026-10-27)

| ID | Evidence | Class | What it establishes / limit |
|---|---|---|---|
| E16 | Current source and connection map; SHA-256 identities are recorded in `SESSION-2026-10-27.md` | OBSERVED | The open workspace contains a React/Vite frontend with an explicit demo/live split, guest `/shop`, Clerk-wrapped `/staff/checkout`, a Fastify API, custom `@clerk/backend` token verification, PostgreSQL migrations, and frontend API requests. Source inspection does not prove runtime connectivity, authorization behavior, or a successful sale. |
| E17 | `git status --short` and `git --no-pager ls-files` attempt from the application workspace | OBSERVED failure | Git could not change to the derived parent repository path; full revision and dirty-tree identity remain unknown. No Git workaround was attempted. |
| E18 | Root/API test, lint and build attempts from the Windows runner | OBSERVED failure | PowerShell rejected `npm` with `AuthorizationManager check failed`; invoking `npm.cmd` reached Node v22.13.1, then failed with `EPERM: operation not permitted, lstat 'C:\'`. Repository engines require Node 24.x. No test/build/lint script executed; test count is zero. This is a runner/runtime blocker, not an observed application test failure. |
| E19 | `.github/workflows/scan-and-go.yml` read-only inspection; SHA-256 recorded in `SESSION-2026-10-27.md` | OBSERVED | The workflow selects Node 24 and PostgreSQL 17. Historical E05 reports local PostgreSQL 18. No workflow run was inspected, so CI remains unverified and the database-version discrepancy is unresolved. |
| E20 | Read-only inspection of the `/v1/staff/checkouts/complete` handler in `api/src/checkout.ts` | OBSERVED | After staff confirms existing-till payment, the handler inserts a sale, decrements `location_stock`, and records a stock movement within its transaction. The source file hash is recorded in the session report. Static behavior is not a successful runtime test. |
| E21 | Owner decision recorded 2026-10-27: till/POS also deducts stock; pause pilot checkout until the stock-authority/synchronization design is approved | REPORTED | The current app also decrements stock. Pilot checkout is paused; the actual single stock authority and synchronization/reconciliation mechanics remain unresolved. |

These observations do not promote any Pathfinder gate to `passed`. Configuration values and secrets were not read or printed. Historical reported test counts remain reported, not current execution evidence.
