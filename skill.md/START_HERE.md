# InventoryPro Pathfinder

**Prepared: 21 October 2026 · Baseline v1 · Release decision: NOT ASSESSED / HOLD**

A working map for the owner and the AI that can access the complete application. It describes what must work, what is reported to exist, how to repair it, and what evidence is needed before shipping.

## Read in this order

Start with the plain-language [Owner brief](00_OWNER_BRIEF.md).

1. [System, stack, integrations and design](01_SYSTEM_REPORT.md)
2. [Repair plan and acceptance gates](02_REPAIR_PLAN.md)
3. [AI handoff and working agreement](03_AI_HANDOFF.md)
4. [Owner decisions and questions](04_DECISIONS.md)
5. [Evidence register and limitations](05_EVIDENCE_REGISTER.md)
6. [Official references](06_REFERENCES.md)
7. [Progress ledger](progress.json)
8. [Report template for every AI work session](UPDATE_TEMPLATE.md)

## Current conclusion

There is enough reported implementation to pursue integration and verification. There is not enough independently available evidence to approve a pilot. Reports describe two different versions: a browser-storage demo and a Fastify/PostgreSQL implementation. Their test counts, routes, adapters and authentication setup must be reconciled before claiming one complete working product.

The latest supplied report says the frontend key now resembles a development key, while the backend secret still matches a placeholder heuristic. That is an unresolved configuration finding, not proof of an invalid Clerk secret. Actual token verification must establish whether configuration works.

## Use this pack in VS Code

1. Download and extract this pack.
2. Copy this folder into the complete application as `docs/pathfinder/`. Keep any existing documents and changes.
3. Open the complete application's folder in VS Code, not a browser-download wrapper directory.
4. Paste the starter message from [AI handoff](03_AI_HANDOFF.md) into Copilot or Claude.
5. Have the AI create dated session reports using UPDATE_TEMPLATE.md and update progress.json with evidence.
6. Review the findings and unresolved owner decisions before release.

Copying files alone does not guarantee automatic AI discovery. Explicitly reference `docs/pathfinder/START_HERE.md` in the chat. If useful, append the short discovery instruction in the handoff to existing repository instructions; never overwrite those instructions.

## Scope of this baseline

This pack uses supplied configuration/test files, the owner's pasted agent reports, prior local investigation, and official documentation. The current Windows project and new ZIPs are not available in this sandbox. No current application code was repaired, no new app tests ran here, and no Clerk account, database, Git link or deployment was changed.

All initial progress gates remain unverified. Historical reported passes are preserved in the evidence register. They are not discarded, added across branches, or promoted to fresh passes without checking input equivalence.

## Intended outcome, pending confirmation

A supervised first-store pilot: guest shopping, staff verification, payment at an existing till, server-recorded confirmation, a final receipt, and exactly one inventory deduction. POS integration and large-scale rollout require later decisions. See the decision log before treating this as agreed scope.
