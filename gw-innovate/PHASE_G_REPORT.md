# Phase G report — Procurement and departmental requests

## Implementation status

Phase G is implemented on `feature/integrated-ecosystem`. Authenticated department requests persist through the existing PostgreSQL-backed repository and create linked Procurement queue records in one transaction. Each request records a type, specification, quantity, justification, required date, project, and activity key. The server verifies project ownership or department membership and validates the activity when the project record provides an activity registry.

Procurement officers can record quotations from verified suppliers, assign an active Procurement officer, set deadlines, add delay reasons, and close requests as cancelled or failed with a reason. Procurement stage transitions preserve the existing sequential workflow. Linked department requests are updated and affected users receive in-app notifications after each stage change.

Finance officers can record available amounts, commitments, currency, approval references, decisions, and payments. Phase G approvals require available budget, a positive commitment, and currency. Commitments cannot exceed availability. Payments require an approved budget, matching currency, and amounts within both the remaining commitment and available balance. Request and payment keys cannot overwrite existing Phase G records. Finance decisions and payment records update Procurement and department request records and notify the requester, Procurement officers, and department members.

## Web and Android interfaces

The React web app exposes the Department Request form, status list, Procurement record details, and Finance Dashboard. The Expo Android app exposes corresponding department request, Procurement details, and Finance workflows alongside the existing Procurement workspace. Both clients refresh status by polling; real-time push delivery is not configured.

## Authorization and persistence

API role checks enforce request submission, Procurement details and stage permissions, Finance budget decisions, and payment creation on the server. Department users see only requests they submitted or requests in their department. Procurement and Finance visibility follows the server role matrix. The Finance decision route uses version checks and a transaction to update the budget, Procurement record, linked request, audit trail, and notifications together. Payments update the approved budget and linked records transactionally.

Phase G adds no database migration. It reuses existing generic records, audit, notification, and transaction support. Local PostgreSQL execution was not available; the fresh-migration/security job remains the CI verification path.

## Automated tests and local checks

Backend tests passed **93/93**, including request submission and Procurement queue visibility; project/activity association; Finance approval visibility to Procurement and the requesting department; authorization denials; sequential stage enforcement; supplier quotation, deadline, delay and cancellation handling; payment boundaries; duplicate-key prevention; and invalid calendar dates. Backend TypeScript, build, and high-severity dependency audit passed with zero reported vulnerabilities.

The web TypeScript check, production build, and high-severity audit passed with zero reported vulnerabilities. Expo TypeScript, lint, public config, and **14/14** mobile contract tests passed. The Expo audit reports three low-severity findings; the high-severity audit gate passed. `git diff --check` passed.

Implementation commit [`717c2b90b57a243db81bbc312c5e9084a6bf9699`](https://github.com/saedhawwa23-rgb/Chatgpt-/commit/717c2b90b57a243db81bbc312c5e9084a6bf9699) passed all four GitHub Actions jobs in [run 48345719127](https://github.com/saedhawwa23-rgb/Chatgpt-/actions/runs/48345719127), which tested that exact SHA. Backend, web, mobile, and fresh PostgreSQL migrations/security assertions all succeeded.

## Institutional confirmations required

- Procurement, Finance, department, and leadership role mapping and approval authority: **[INSTITUTIONAL CONFIRMATION REQUIRED]**.
- Official project activity registry, activity identifier format, and rules for cross-department requests: **[INSTITUTIONAL CONFIRMATION REQUIRED]**.
- Exact approval thresholds, commitment rules, delegation, separation of duties, and escalation authority: **[INSTITUTIONAL CONFIRMATION REQUIRED]**.
- Authoritative currency list, rounding rules, exchange-rate policy, payment references, and reconciliation rules: **[INSTITUTIONAL CONFIRMATION REQUIRED]**.
- Procurement stages, quotation/tender requirements, supplier eligibility, outcome taxonomy, required deadlines, and SLA/escalation handling: **[INSTITUTIONAL CONFIRMATION REQUIRED]**.
- Department directory membership and notification delivery/retention policy: **[INSTITUTIONAL CONFIRMATION REQUIRED]**.

No merge, deployment, or live Supabase change was performed. The feature branch remains unmerged and undeployed.
