# GW INNOVATE roadmap, risk register and approval decisions

## Risk register

| Risk | Impact | Treatment / gate |
|---|---|---|
| Two competing financial masters | Conflicting GL, suppliers, payments and audit | Select exactly one ERP/procure-to-pay master before implementation. |
| Copyleft or mixed licensing | Redistribution/customization obligations and legal exposure | Review GPL/AGPL/MPL/dependency/submodule obligations; approve architecture with counsel. |
| Weak or unproven tenant isolation | Cross-institution disclosure or unauthorized actions | Prefer separate instances/sites or complete adversarial authorization testing before shared deployment. |
| Inovex authorization defects | Confidential startup/investor/document compromise | Keep out of production; redesign auth, RBAC, storage, audit and admin lifecycle. |
| StockYard browser-only storage | Lost, altered or non-authoritative procurement records | Prototype/reference only; do not connect to authoritative workflows. |
| HexProcure dependency findings | Supply-chain and runtime exposure | Triage 18 reported vulnerabilities and rerun audit before pilot. |
| Unverified build and test status | False confidence in integration readiness | Reproduce CI-equivalent builds/tests on pinned commits in isolated environments. |
| Local files and uploads | Data loss, malware, leakage and weak retention | Use private object storage, scanning, encryption, retention/legal hold and restore drills. |
| Moving default branches | Reproducibility and migration breakage | Pin releases/commits, record clone date, maintain upgrade rehearsal. |
| Missing education/research lifecycle | Institutional requirements remain unserved | Fund GW-native Student/Teacher and Research/Laboratory workstreams. |
| Integration drift | Incorrect totals/statuses across systems | Versioned contracts, canonical IDs, outbox/inbox, reconciliation and dead-letter operations. |
| Offline replay conflicts | Unauthorized or stale mobile changes | Policy-version validation, idempotency, conflict review and encrypted expiring cache. |
| Incomplete security assurance | Undetected vulnerabilities or compliance failures | SSO/MFA/SCIM, least privilege, secrets, independent testing, SBOM and incident response. |
| Unproven DR and sizing | Extended outage or irreversible loss | Load test, backup/restore drills, RPO/RTO approval and capacity model. |

## Staged implementation roadmap

### Stage 0 — institutional decisions and controls

Approve the 15-system ownership model, financial-master selection criteria, tenancy model, data classification, legal/licensing review, identity standard, records-retention rules, RPO/RTO and support ownership. No candidate is production-approved at this stage.

### Stage 1 — reproducible technical pilots

Pin supported releases or exact commits. Reproduce CI-equivalent tests for ERPNext, OpenProject, Leihs, Dolibarr, HexProcure and OpenBusinessERP using their required databases/toolchains. Run dependency/SBOM/security checks, API smoke tests, role-negative tests, backup/restore and basic performance tests. Exclude Inovex and StockYard from authoritative pilot data.

### Stage 2 — choose the financial master and project service

Run real GW scenarios: requisition-to-PO, approval, receipt, invoice, payment/accounting, asset, budget, supplier and audit; plus project creation, dependencies, work packages, budgets, actuals, evidence and reporting. Select one ERP master and decide whether OpenProject is the project system of record. Record rejected alternatives and reasons.

### Stage 3 — identity, canonical data and integration foundation

Implement GW identity and role mapping, canonical IDs, API gateway/event contracts, outbox/inbox, retry/dead-letter, reconciliation dashboards, audit evidence and service health. Integrate a small end-to-end slice: person → project → requisition → PO → receipt → invoice → report.

### Stage 4 — equipment, research and institutional services

Pilot Leihs for equipment and laboratory resources. Build or integrate Student & Teacher Network, Research & Laboratories, Innovation & Incubation and Startup & Business Hub as GW-owned services. Apply common identity, evidence, retention and analytics contracts.

### Stage 5 — Android offline and analytics

Add encrypted offline command queues, policy-aware replay, conflict review and device revocation. Build the warehouse/BI layer with governed KPI definitions, lineage, role-safe dashboards and transparency publication controls.

### Stage 6 — operational acceptance

Complete accessibility, privacy/residency, penetration, restore, failover, load, migration, support and incident exercises. Obtain institutional approval before production deployment. Maintain upgrade rehearsals and a decision log.

## Decisions requiring explicit institutional approval

1. ERPNext versus Dolibarr as the single financial/procure-to-pay master; whether OpenBusinessERP deserves a separate beta pilot.
2. Whether OpenProject is the authoritative project-execution system and how it exchanges budgets/actuals with the ERP.
3. Separate service instances/sites versus a shared deployment and its tenant boundary.
4. Licensing and redistribution strategy for GPL/AGPL candidates, dependencies and Leihs submodules.
5. Institutional IdP protocol and lifecycle standard: OIDC/SAML, MFA, SCIM, service accounts and privileged access.
6. GW-native scope and budget for Student & Teacher Network, Research & Laboratories, Innovation/Incubation and Startup/Business Hub.
7. Data classification, residency, retention, legal hold, audit immutability and external AI/OCR/payment data handling.
8. Backup/RPO/RTO targets, operational ownership, monitoring and incident response.
9. Required local tax/accounting, procurement-law, accessibility and public-reporting controls.
10. Production go/no-go criteria and the authority allowed to approve an external service action.
