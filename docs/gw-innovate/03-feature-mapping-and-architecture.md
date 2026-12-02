# GW INNOVATE feature mapping and integration architecture

## Architectural principle

GW INNOVATE remains the institutional master system. External platforms are bounded services connected through documented APIs and events. No external service may bypass GW approval, accountability, identity, evidence or audit rules. ERPNext and Dolibarr must not run as competing financial masters.

The recommended target is a federated architecture:

1. **GW identity and governance layer:** canonical people, departments, roles, approval authority, institutional policies, audit evidence references and records-retention rules.
2. **One financial/procure-to-pay master:** select ERPNext or Dolibarr after a localization and requirements pilot. OpenBusinessERP is an alternative beta pilot, not an automatic third option.
3. **Project execution service:** OpenProject for work packages, dependencies, Gantt/Kanban, workflow, project communication and accountability.
4. **Equipment and laboratory resource service:** Leihs for equipment pools, reservations, lending/returns and pickup logistics; integrate assets and finance back to the financial master.
5. **Optional bounded procurement component:** HexProcure only if its single-organization model, vulnerability findings and database-backed tests are remediated. It must not become a second supplier, payment or GL authority.
6. **GW-native services:** Student & Teacher Network, Research & Laboratories lifecycle, Innovation & Incubation, Startup & Business Hub, governance/records and institution-wide Analytics & Transparency remain native or use dedicated institutional services.
7. **Integration and analytics layer:** API gateway/event bus, canonical-ID registry, reconciliation workers, data warehouse/BI, observability and evidence provenance.

## Mapping to all 15 GW INNOVATE systems

| Core system | Best candidate support | Native GW requirement / gap |
|---|---|---|
| Leadership & Governance | OpenProject workflows; selected ERP controls; OpenBusinessERP audit/compliance modules | Board/GRC, delegated authority, policy register, institutional decisions and records governance remain GW-native. |
| Project Accountability | OpenProject primary; OpenBusinessERP as construction-controls alternative | Define GW project IDs, stage gates, evidence, accountability matrix and institutional outcome reporting. |
| Finance & Administration | One of ERPNext or Dolibarr; OpenBusinessERP only after beta pilot | Choose one GL/AP/AR, budget, asset and payment master; validate local tax/accounting and support. |
| Procurement Management | Selected ERP; HexProcure bounded P2P pilot; StockYard reference only | GW approval authority, procurement law/policy, tender evidence, segregation of duties and audit retention. |
| Supplier & Market Intelligence | ERP supplier master plus external intelligence integrations | No candidate provides complete market intelligence, sourcing analytics or supplier-risk intelligence. |
| Technology Department | OpenProject delivery work; Leihs equipment; GW/IAM/ITSM integrations | CMDB/ITSM, architecture governance, access lifecycle, operations monitoring and service ownership. |
| Innovation & Incubation | Rebuild secured Inovex concepts; GW-native workflow | Cohorts, applications, stage gates, experiments, IP, mentoring, grants and outcome measures. |
| Student & Teacher Network | None of the candidates is sufficient | Dedicated SIS/LMS/network service, institutional identity, affiliations, privacy and academic workflows. |
| Research & Laboratories | Leihs equipment/resources; ERP purchasing; OpenProject accountability | LIMS/ELN, samples, protocols, instruments, calibration, ethics, chain of custody and research governance. |
| Project Resource Management | OpenProject; OpenBusinessERP; Leihs for equipment | Skills, capacity, utilization, labor/resource costing and cross-project allocation need validation/customization. |
| Contracts & Partnerships | ERPNext/Dolibarr/OpenBusinessERP contract features | Obligations, renewals, legal approvals, signatures, partner governance and evidence must be centralized. |
| Startup & Business Hub | Secured GW-native incubation service; Inovex only as prototype | Venture/company onboarding, cohort management, mentoring, investor relations, funding and portfolio analytics. |
| Industry & Opportunities | ERP CRM/OpenBusinessERP tendering; OpenProject tracking | Industry intelligence, placement/opportunity network, matching and partner lifecycle require integration. |
| Communication & Reporting | OpenProject and ERP reporting/notifications; OpenBusinessERP documents | Institutional omnichannel delivery, records retention, disclosure, report governance and accessibility. |
| Analytics & Transparency | Warehouse/BI/publication layer fed by all systems | Canonical KPI definitions, lineage, role-safe transparency, open-data controls and reconciliation. |

## Canonical identifiers and ownership

| Entity | Canonical owner | Required integration identifiers |
|---|---|---|
| Person, account, role, department | GW identity/governance | `gw_person_id`, `gw_org_id`, `gw_role_id`, external subject IDs |
| Project and work package | GW project registry; execution details in OpenProject | `gw_project_id`, `gw_work_item_id`, external project/work-package IDs |
| Supplier and market entity | Selected financial master, enriched by GW intelligence | `gw_supplier_id`, legal registration ID, external supplier IDs |
| Item, asset, equipment and location | Financial/asset master plus Leihs resource service | `gw_item_id`, `gw_asset_id`, serial/lot IDs, `gw_location_id` |
| Procurement, contract and commitment | Selected financial master/GW approval layer | `gw_requisition_id`, `gw_po_id`, `gw_contract_id`, `gw_commitment_id` |
| Evidence and audit event | GW evidence/audit layer | immutable event ID, actor, authority, timestamp, source system, hash/reference |
| KPI and report | GW analytics catalog | metric ID, definition version, data cut, lineage, authorization scope |

External systems may retain operational identifiers, but every cross-system record must carry its GW identifier after reconciliation. Avoid dual writes to authoritative objects.

## Synchronization and failure rules

- Use versioned REST/GraphQL APIs or signed events. Pin API versions and run contract tests on every upgrade.
- Use an outbox/inbox pattern with idempotency keys. Every message records source, event ID, schema version, attempt count and correlation ID.
- Treat approval and accountability events as append-only evidence. A downstream service may request an action but cannot self-approve it.
- Retry transient failures with bounded exponential backoff. Dead-letter messages require an accountable operator and a replay-safe procedure.
- Reconcile supplier, project, asset, purchase order, receipt, invoice and contract totals on a schedule. Report drift to GW Analytics & Transparency.
- Define conflict ownership before implementation. For example, ERP owns approved supplier and invoice totals; OpenProject owns work-package status; Leihs owns reservation/lending state; GW owns institutional identity and approval authority.
- Do not delete source evidence when a remote object is removed. Tombstone it and preserve the GW reference and reason.
- Monitor API health, queue lag, failed reconciliation, authentication failures, privileged changes, backup status and storage thresholds.

## Offline Android synchronization

The Android application remains the user-facing institutional layer. Offline-capable screens should use a local encrypted queue of authorized commands and evidence references, not a second authoritative ledger. Each command has a client-generated idempotency key, actor, device/session reference and policy version. On reconnect, GW validates authorization and policy version before committing; conflicts are surfaced for review rather than silently overwritten. Sensitive cached data requires expiry, encryption, remote revocation and explicit wipe behavior.

## Backup, recovery and health

Every service must document RPO/RTO, database and object-storage backups, encryption, retention, restore drills, migration rollback, dependency images and contact ownership. Health checks must distinguish process-up from database/API/queue readiness. GW should expose a service registry with version, commit, schema version, last successful sync and last reconciliation result.
