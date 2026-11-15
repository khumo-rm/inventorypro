# 4. Owner decisions and product questions

This is a decision register, not a list of assumed answers. Ask high-impact questions first. Recommendations below are proposals. Record answer, date, owner and affected gates when accepted.

| ID | Question | Recommended starting point | Status |
|---|---|---|---|
| D01 | Is the next goal a demonstration, one-store pilot, or a live POS-connected service? | Supervised one-store pilot after synthetic rehearsal | Owner selected supervised one-store pilot using existing till on 2026-10-27; pilot approval remains pending |
| D02 | Which project/version is authoritative? | Inspect both; prefer preserving the reported database backend while integrating compatible frontend improvements | Owner selected current workspace as primary on 2026-10-27; historical alternative remains unavailable and unverified |
| D03 | Which country, currency and tax-inclusive/exclusive rules apply? | Explicit store settings, no invented currency/rate; define rounding | Owner selected South Africa, ZAR, VAT-inclusive pricing and 15% VAT on 2026-10-27 |
| D04 | Who takes payment and what till reference is recorded? | Existing till; authorized staff records confirmation and reconciliation reference | Owner selected existing-till receipt/transaction number as the staff-recorded reference on 2026-10-27; store process confirmation remains pending |
| D05 | Does the till separately track/deduct stock? | Choose one stock authority and a reconciliation process before live use | Owner reports the till/POS also deducts stock and chose to pause pilot checkout until the authority/synchronization design is approved; the actual authority remains unresolved |
| D06 | What products are in the first catalog? | Packaged, fixed-price barcoded goods first; decide weighed/restricted goods separately | Awaiting owner/store |
| D07 | What checks compare physical goods with scanned items? | Store-approved assisted verification and exception handling | Awaiting store |
| D08 | How are returns, voids, refunds and erroneous staff confirmations handled? | Document existing till/manual procedure until audited app support is verified | Awaiting store |
| D09 | Which devices and staff scanners must work? | One named customer phone/browser pair and staff device for first rehearsal; then expand | Awaiting owner |
| D10 | Should guests need an account? | Guest shopping; staff-only sign-in | Prior preference; reconfirm only if changed |
| D11 | Which Clerk app owns development users? | Intended “Scan to go”, app_3KvQpoGjdTVHjdHR8bms4VqvXSr; inspect current effective config | Intended selection known; connection unverified |
| D12 | Is localStorage inventory real data requiring migration? | Treat as potentially real; backup/preview/explicit manager approval | Unresolved; conservative handling |
| D13 | What happens when connectivity fails? | Save basket where feasible, require server verification to complete sale, no offline payment claim | Proposed |
| D14 | What expires after 15 minutes, and how does renewal work? | Checkout token/session per confirmed contract; approval invalidated when revision changes | Prior requirement; semantics to verify |
| D15 | Are product reservations needed? | No reservation while shopping; atomic availability check at completion | Prior preference |
| D16 | What counts as success for checkout time and stock accuracy? | Agree measurable targets and sample size before pilot | Awaiting owner/store |
| D17 | Who hosts/supports the pilot and controls accounts? | Owner-controlled service accounts; Vercel/Render/Neon only if selected | Awaiting owner |
| D18 | Who approves a pilot, handles support and can stop it? | Named product owner plus store representative; documented fallback to normal till | Awaiting owner/store |
| D19 | What receipt content, retention and customer-data rules apply locally? | Collect minimal guest data; decide jurisdiction/store receipt requirements before live sales | Awaiting owner/store |

## First three questions for the next AI

1. Which complete source copy is authoritative, and can the other historical version be provided for comparison?
2. Which country/currency/tax settings and product categories apply?
3. What store process governs the existing till, stock deduction, reconciliation and payment reference?

Clerk secrets are not answers to be pasted into this register. Non-secret user IDs may be used for authorized provisioning, but prefer storing synthetic identities in the local test setup rather than public reports.

## Alternatives to evaluate

- **Demo release:** easiest to share for feedback; label simulated transactions and local data. Cannot be sold as a shared operational inventory system.
- **Supervised pilot:** real shared backend, staff authentication, normal till payment and verified operational procedures. Selected by the owner on 2026-10-27; pilot approval and operational readiness remain pending.
- **POS-connected release:** may deliver the largest time saving but requires a particular retailer/POS provider, payment/reconciliation design, and integration evidence. Do not guess provider capabilities.

## Decision entry template

ID / date / owner / chosen option / reason / alternatives considered / effect on scope / affected gates / evidence needed / revisit condition.

## Decisions recorded

- **D01 / 2026-10-27 / owner / supervised one-store pilot using the existing till / reason not supplied / alternatives considered: labeled demo and POS-connected product / scope: prioritize a supervised pilot and its synthetic rehearsal; this is not approval to deploy, process real payments, or start a live pilot / affected gates: G07-G11 / evidence needed: current real-integration rehearsal, CI, operations and store acceptance evidence / revisit condition: owner changes milestone or pilot evidence changes the recommendation.**
- **D02 / 2026-10-27 / owner / current open InventoryPro workspace is primary / reason: selected from the available options; no additional rationale supplied / alternatives considered: pause for or compare another complete source / scope: current workspace governs future source-dependent work; do not overwrite or infer behavior from the unavailable historical variant / affected gates: G01-G09 / evidence needed: full revision, dirty-tree identity and current acceptance checks / revisit condition: owner supplies another source or changes primary-source selection.**
- **D03 / 2026-10-27 / owner / pilot country South Africa; currency ZAR; VAT-inclusive pricing; 15% VAT / reason not supplied / alternatives considered: VAT-exclusive pricing and other rates / scope: pilot tax assumptions selected; no production configuration changed / affected gates: G03, G04, G06, G07, G10, G11 / evidence needed: apply in the authorized test business and verify basket/receipt rounding against owner-approved examples / revisit condition: pilot jurisdiction or tax policy changes.**
- **D04 / 2026-10-27 / owner / existing-till payment with till receipt or transaction number recorded by staff / reason not supplied / alternatives considered: staff confirmation without a reference / scope: manual confirmation only; no POS or payment-provider integration implied / affected gates: G07, G10, G11 / evidence needed: synthetic rehearsal verifies reference capture and reconciliation with store process / revisit condition: store selects a different till workflow.**
- **D05 / 2026-10-27 / owner / pause pilot checkout until stock-authority and synchronization design is approved / reason: prevent duplicate deductions / alternatives considered: make till/POS authoritative with sync/reconciliation; make InventoryPro authoritative and change till behavior / scope: no pilot checkout or stock deduction behavior changes until the design is approved; actual stock authority remains undecided / affected gates: G07, G10, G11 / evidence needed: approved single stock authority and verified reconciliation procedure / revisit condition: owner/store approves the design.**
