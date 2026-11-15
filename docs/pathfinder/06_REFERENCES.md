# 6. Official references

Checked on 21 October 2026. URLs returned HTTP 200 during preparation. Documentation is guidance, not application verification. Follow the installed SDK/framework version and repository instructions. Latest documentation may describe a newer SDK generation.

- **R01 — [React](https://react.dev/learn)**: React component/state design; the UI still needs behavior tests.
- **R02 — [Vite environment loading](https://vite.dev/guide/env-and-mode)**: Frontend .env loading, VITE_ exposure, precedence and restart behavior.
- **R03 — [Clerk React setup](https://clerk.com/docs/react/getting-started/quickstart)**: React provider/sign-in integration; preserve staff-only mounting and existing SDK generation.
- **R04 — [Clerk CLI existing-app linkage](https://clerk.com/docs/cli)**: Existing application link/env behavior. Do not rerun init in an existing integration.
- **R05 — [Clerk session-token forwarding](https://clerk.com/docs/guides/development/making-requests)**: Session token forwarding between different origins; API still must verify and authorize.
- **R06 — [Clerk automated authentication testing](https://clerk.com/docs/guides/development/testing/playwright/overview)**: Authentication-aware browser testing; never equate mocked identities with real sign-in.
- **R07 — [Fastify request validation](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/)**: Request/response validation at Fastify boundaries; validation alone is not authorization.
- **R08 — [PostgreSQL transaction isolation](https://www.postgresql.org/docs/current/transaction-iso.html)**: Concurrency/isolation semantics behind atomic sales; verify actual SQL and locking.
- **R09 — [Node runtime environment flags](https://nodejs.org/api/cli.html)**: Node environment loading and process flags; the report says dotenv already exists, so inspect first.
- **R10 — [Camera permissions and secure contexts](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)**: Camera permission, secure contexts and resource lifecycle; phone testing still required.
- **R11 — [Playwright testing guidance](https://playwright.dev/docs/best-practices)**: Independent contexts, resilient browser tests and meaningful user-flow assertions.
- **R12 — [GitHub Actions Node.js builds](https://docs.github.com/en/actions/tutorials/build-and-test-code/nodejs)**: CI installation/build/test patterns; require a real workflow run.
- **R13 — [WCAG accessibility standard](https://www.w3.org/TR/WCAG22/)**: Accessibility acceptance criteria; the report does not claim WCAG conformance.
- **R14 — [Clerk Fastify reference (conditional SDK relevance)](https://clerk.com/docs/fastify/getting-started/quickstart)**: Conditional reference only: current reported API uses a custom backend verifier, not this plugin.
- **R15 — [Vercel Vite deployment](https://vercel.com/docs/frameworks/frontend/vite)**: Proposed frontend provider; confirm selection and deep-link behavior.
- **R16 — [Render Node deployment](https://render.com/docs/deploy-node-express-app)**: Proposed backend provider; page uses Express examples, adapt only platform guidance for Fastify.
- **R17 — [Neon database connections](https://neon.com/docs/connect/connect-from-any-app)**: Proposed managed PostgreSQL connection setup; no Neon deployment is confirmed.

## Project evidence references

- E01: supplied root package.json and lockfile, identified in 05_EVIDENCE_REGISTER.md.
- E02: supplied README/config/test attachments; historical snapshots only.
- E05–E14: owner-provided Copilot, Claude and terminal reports in this conversation. They must be attached or summarized with dates in the actual project for an independent agent to inspect.
- Current full source is the next AI’s first required reference; this pack does not replace it.
