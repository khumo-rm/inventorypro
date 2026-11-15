# Owner brief: what needs to happen next

**21 October 2026 — report baseline, not release approval**

## What you are building

One connected system with three experiences:

- Customers scan products, edit their basket and present one checkout code.
- Staff retrieve the basket, check corrections and record payment confirmation.
- Managers maintain products, inventory, staff access and stock history.

The suggested first release is a supervised store pilot using the existing till. That proposal still needs your confirmation.

## What appears to exist

The supplied reports describe React/TypeScript screens, barcode scanning, basket/QR features, a Fastify API, PostgreSQL stock/sales logic, and Clerk staff authentication. Historical reports include passing unit and database integration tests. The available complete source does not match those latest reports, so this pack does not independently certify their current behavior.

There are two development versions. Claude's version describes a browser-storage demo; Copilot's describes a shared database backend. Keep both until they are compared. The priority is to connect one coherent frontend to one real backend, preserving useful work from each.

## What is blocking confidence

1. The main source version and repository scope are unclear.
2. The intended Clerk application and effective backend secret still need runtime confirmation.
3. Node, Git and browser tooling have different reported access failures; they are separate issues.
4. A real customer-to-staff checkout with Clerk, API and database has not been evidenced.
5. New sign-in/provisioning UI tests, physical-phone scanning, accessibility and CI need current results.
6. Payment, stock reconciliation, returns, recovery and store approval need an operating plan.

## What the next AI should do

Use the [repair plan](02_REPAIR_PLAN.md), fix the first independent blocker, run meaningful checks, and create a session report. Each report should state what changed, what passed, what failed, what is blocked and the next action. The AI should not keep requesting the same key entry or retrying an identical denied command without new evidence.

The AI may recommend technical readiness based on evidence. You and the store decide whether to run a pilot. Shipping, deploying, changing accounts or processing real payments requires separate authorization.

## Your first decisions

- Is the next milestone a demo, supervised pilot, or POS-connected product?
- Which source copy should be primary, or should the AI compare both first?
- Which store, country/currency, product categories and till process will be used?

A detailed [decision register](04_DECISIONS.md) records these and later questions. Do not send secrets as answers.

## What “done” should mean

A customer and a staff member use different devices/browser sessions. The customer creates a basket; staff retrieves and corrects it; the customer approves the revision; staff records the agreed test payment confirmation. A receipt appears, inventory changes once, retries do not duplicate the sale, and unauthorized access fails. The current source passes required checks and CI, and the store has a recovery and reconciliation procedure.

That is the evidence to collect before discussing a live pilot. Passing a build or installing agent skills is only part of it.
