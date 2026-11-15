# 3. AI handoff: discover, inspect, repair and report

## Paste this into Copilot or Claude

```text
Read docs/pathfinder/START_HERE.md and its linked reports. Use progress.json
as a starting checklist, not as proof or authority. Read repository instructions
and inspect current source before implementation. This pack includes reported
facts and proposals; reconcile each against the actual project.

The objective is a working inventory + scan-and-go application, followed by an
evidence-based pilot recommendation. Do not deploy, merge, process real payments,
send external messages, or change external accounts without separate authorization.

First identify the primary project/version, repository scope, current tree identity,
SDK versions, routes, API adapter, migrations and environment loading. Preserve
unrelated changes and both versions. Do not run Clerk init or switch applications
as an automatic repair. Do not read, print or commit secret values; use redacted
presence/effective-configuration checks through the available approved mechanism.

Use installed skills only where relevant: locate and read their SKILL.md first.
Suggested skills: clerk-react-patterns, clerk-testing, clerk-cli, clerk-backend-api.
Report which were actually loaded. Preserve existing SDK generation and inspect
whether guidance fits the custom verifier. Skills are guidance, not tests, account
permissions, or evidence of app correctness. Respect explicit skill/user restrictions.

Work through the applicable acceptance gates in dependency order. Explain the
proposed changes before implementing material architecture, contract, business-rule
or account changes. Resolve routine compatible fixes within the task's authorization.
Ask the owner the highest-impact unresolved questions from 04_DECISIONS.md and
continue work that does not depend on their answers.

Before tests, check the existing validation record and prior session reports.
Reuse valid results only if relevant source, config, lockfiles, runtime and fixtures
are equivalent. Record why a result is reused or outstanding. Run the narrowest
meaningful coverage plus mandatory repository checks. Do not remove assertions,
skip failing tests or substitute mocked results to satisfy a gate.

For every significant finding: expected behavior, reproduction/evidence, root cause
or uncertainty, smallest repair, regression check, and observed result. Differentiate
actual defects, missing product features, setup failures and verification gaps.
Respect explicit access denials. Do not repeatedly retry the same denied operation.
Describe exact prerequisites and independent work still possible. User-run checks
remain user-reported unless their output/evidence is inspected.

After each work session, create a dated report from UPDATE_TEMPLATE.md. Update
progress.json and the evidence register with status and evidence references.
Do not change the original reports to make historical claims disappear.
Never mark a gate passed from source inspection alone when execution is required.

Before recommending a pilot, provide current evidence for database concurrency,
real staff sign-in, cross-store/customer authorization, a complete two-context
browser checkout, stock/receipt reconciliation, physical-device scanning and CI.
Seek an independent review through available authorized tools when practical;
otherwise mark independent review not performed. Do not invent a reviewer or pass.

Start with G01: give a concise current-source/connection map and the first repair
plan. Then proceed with authorized independent work and report concrete results.
```

## Optional discovery instruction

Append to existing repository guidance only after reviewing it; do not replace instructions:

> For InventoryPro integration, QA and release-readiness work, read docs/pathfinder/START_HERE.md. Treat reported statuses as evidence to reconcile with current source. Update progress.json and create a dated session report after changes or verification.

Whether Copilot automatically loads a user-level skill depends on its environment and configuration. Explicitly ask it to locate/read the skill and report that action. Installing eight skills is not equivalent to executing eight tests.

## Evidence and progress format

Allowed gate statuses: `unverified`, `in_progress`, `passed`, `failed`, `blocked`, `not_applicable`. Not applicable needs a documented scope decision. A passed gate must include current evidence. Preserve prior failed results and the subsequent fix/rerun history.

Each evidence record needs: date; gate ID; command/action; explicit working directory; full revision plus dirty-tree identity; relevant content hashes; runtime/dependency/configuration identities; fixture/service mode; exit code where available; meaningful executed test count; observed outcome; and a redacted artifact/report reference.

Do not store environment values, session tokens, one-time sign-in links, database passwords or customer data. Screenshots and browser traces may contain them; sanitize before sharing. Never copy .env files into a delivery archive.

A local file change is not a Git commit, a successful build is not a deployed service, a skill is not a test, a mocked browser run is not a database integration test, and an AI recommendation is not store-owner acceptance.

## Stop repeating setup questions

If a placeholder is reported again, establish the exact active project and effective file/loading path once. Distinguish user-edited files from CLI-written parent files and inherited environment. If current values cannot be inspected safely, ask for a specific local configuration action and continue unrelated work. Do not ask for keys in chat.

If Node is denied access to C:\, classify whether the normal host terminal can run the same documented command. Record both contexts. Do not describe all Windows errors as one “sandbox issue,” globally change permissions, or run unrestricted shell workarounds after explicit denials.
