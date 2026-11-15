# 4. Owner decisions and product questions

This is a decision register, not a list of assumed answers. Ask high-impact questions first. Recommendations below are proposals. Record answer, date, owner and affected gates when accepted.

| ID | Question | Recommended starting point | Status |
|---|---|---|---|
| D01 | Is the next goal a demonstration, one-store pilot, or a live POS-connected service? | Supervised one-store pilot after synthetic rehearsal | Awaiting owner |
| D02 | Which project/version is authoritative? | Inspect both; prefer preserving the reported database backend while integrating compatible frontend improvements | Awaiting comparison/owner |
| D03 | Which country, currency and tax-inclusive/exclusive rules apply? | Explicit store settings, no invented currency/rate; define rounding | Awaiting owner |
| D04 | Who takes payment and what till reference is recorded? | Existing till; authorized staff records confirmation and reconciliation reference | Awaiting store |
| D05 | Does the till separately track/deduct stock? | Choose one stock authority and a reconciliation process before live use | Awaiting store |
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

1. Which complete source copy can it inspect, and which should become the primary version?
2. Is this release a demo or a supervised pilot, and which store/till process will it use?
3. Which country/currency/tax settings and product categories apply?

Clerk secrets are not answers to be pasted into this register. Non-secret user IDs may be used for authorized provisioning, but prefer storing synthetic identities in the local test setup rather than public reports.

## Alternatives to evaluate

- **Demo release:** easiest to share for feedback; label simulated transactions and local data. Cannot be sold as a shared operational inventory system.
- **Supervised pilot:** real shared backend, staff authentication, normal till payment and verified operational procedures. Recommended next business milestone, pending owner decision.
- **POS-connected release:** may deliver the largest time saving but requires a particular retailer/POS provider, payment/reconciliation design, and integration evidence. Do not guess provider capabilities.

## Decision entry template

ID / date / owner / chosen option / reason / alternatives considered / effect on scope / affected gates / evidence needed / revisit condition.
