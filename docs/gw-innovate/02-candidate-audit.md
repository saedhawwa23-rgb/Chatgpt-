# GW INNOVATE open-source candidate audit

**Inspection date:** 2026-12-02 UTC. The commits below are the exact inspected heads. Repository-level source evidence is not a production certification.

## Clone inventory

| Candidate | Repository / inspected branch | Exact HEAD | License | Maturity and verified execution |
|---|---|---|---|---|
| ERPNext | https://github.com/frappe/erpnext (`develop`) | `8e298358239521f7151f24938d3945a594ea7542` | GPL-3.0 | Mature and actively maintained. `python3 -m compileall -q erpnext` passed. Full Bench/database/frontend tests were not run. |
| OpenProject | https://github.com/opf/openproject (`dev`) | `cd85fd9141360492de96478f0810f7d049fe516f` | GPL-3.0-or-later | Mature/stable repository with Rails/Angular code, API v3, migrations and CI. No local build/test or live API execution. |
| Leihs | https://github.com/leihs/leihs (`master`) | `083814634b0bc4e6a2287f9f6ea81df17dbb7c8b` | GPL-3.0 | Mature university equipment platform with many active submodules and CI. Top-level checks exited 127 because asdf/mise/Ruby were unavailable; full tests not run. |
| Dolibarr | https://github.com/Dolibarr/dolibarr (`develop`) | `da3c037a7509d443c650bc4ee31911bbe52366d2` | GPL-3+ | Mature ERP/CRM with PHPUnit/Hurl tests and CI definitions. PHP, Composer, database and test suites were unavailable/not run. |
| Inovex | https://github.com/neshandrag/Inovex (`main`) | `11bedfd9f075cf2bad31f2afb1d9550cd8b4835b` | ISC declared in `server/package.json`; no repository LICENSE | Experimental MVP. Root and server `npm ci`, frontend build and Node syntax check passed; lint failed with 60 errors and 9 warnings; MongoDB connection test timed out. |
| StockYard MVP | https://github.com/SDLC-corp/StockYard-MVP (`main`) | `a46187cf50825dae908822270553321075920bbb` | MIT | Browser-only MVP. `npm test` passed 12 tests and production build passed. No server, database, API, shared data or production auth. |
| HexProcure | https://github.com/maticijus/hexprocure (`main`) | `8abcac3cca877daea32dac0b4cd142b8f492e085` | MIT core; `ee/` has separate draft commercial license | Young v0.1.0 P2P component. `npm ci`, TypeScript, lint and build passed; PostgreSQL-backed tests and Playwright not run. `npm ci` reported 18 vulnerabilities: 15 moderate, 2 high, 1 critical. |
| OpenBusinessERP | https://github.com/datadrivenconstruction/OpenBusinessERP (`main`) | `996b1fc27b40417d8739fdd4abca19400e680006` | AGPL-3.0-or-later | Broad, active, beta-classified construction/business platform. Hygiene, version-sync and migration-head checks passed; full dependency install/build/test/API/database validation not run. |

## Capability and integration findings

### ERPNext

ERPNext is the strongest candidate for Finance & Administration, procurement, supplier management, stock, assets and project-linked accounting. Its Frappe DocTypes, REST/whitelisted methods, roles, document permissions, company restrictions and site-based deployment are substantial integration foundations. It is not a complete governance, education, laboratory, incubation or institutional analytics platform. The inspected branch is a moving `develop`/17.x line; a supported release must be pinned before a pilot.

Security evidence includes Frappe authentication, role/document permissions, user permissions, company restrictions and site/database separation. This is source evidence, not proof of tenant isolation or SSO hardening. ERPNext is GPL-3.0; legal review is required for derivative/custom distribution.

Deployment requires Frappe Bench, Python/Node/Yarn tooling, MariaDB or PostgreSQL, Redis, web and worker processes, schedulers, persistent storage, backups and monitoring. Full installation and tests were not run.

### OpenProject

OpenProject is the strongest candidate for project accountability, work packages, dependencies, Gantt, Kanban/agile boards, workflows, collaboration, reporting and API integration. API v3, OpenAPI material, project/work-package/relation schemas and workflow models are present. Procurement, supplier intelligence, accounting, education and laboratory lifecycles are not first-class capabilities in the inspected scope.

Authorization is project/membership/role based. SCIM, OAuth and OmniAuth-related code exists. The repository documents Basic Auth settings that can grant administrative access; this must be disabled or tightly controlled. A generic tenant identifier and hard tenant isolation were not verified. It is GPL-3.0-or-later.

Deployment requires Rails/PostgreSQL, Node/Angular build tooling, Memcached, GoodJob workers, file storage, and optional Hocuspocus collaboration services. No local or live acceptance tests were run.

### Leihs

Leihs is the strongest narrow candidate for university equipment inventory, resource pools, reservations, lending/returns, pickup logistics, access groups and equipment procurement. It exposes REST/Swagger-style inventory services and GraphQL for borrow/lending/procurement. Its multi-repository architecture and pinned submodules are substantial operational complexity.

Authentication uses sessions and scoped API tokens; route and pool-level authorization, groups, delegations and access rights are present. The architecture provides pool/org controls, not proven SaaS-style hard tenant isolation. Backups are disabled by default in deployment defaults and must be deliberately configured. It is GPL-3.0.

Deployment uses Ansible, PostgreSQL 15 defaults, multiple services, reverse proxy, systemd, mail and separate application ports. Full tests could not run because the required asdf/mise/Ruby toolchain was absent.

### Dolibarr

Dolibarr is a credible ERP/CRM alternative for suppliers, purchase requests/orders, receiving, stock, invoices, payments, accounting, contracts and project administration. It is less suitable as the institutional platform for education, research/laboratory, incubation, governance and advanced analytics without substantial extensions.

It provides per-user API tokens, rights checks, LDAP and optional TOTP/WebAuthn-related paths. Entity-based source patterns exist, while multi-company is described as an external module; end-to-end isolation requires testing. Security.md calls for HTTPS, CSRF, production mode, read-only code, external document storage and Fail2ban. It is GPL-3+.

Deployment requires PHP, MariaDB/MySQL/PostgreSQL, Apache/Nginx and careful document-directory hardening. No PHP/Composer/PHPUnit/Hurl/database execution was available.

### Inovex

Inovex contains useful prototype concepts for incubation applications, startup stages, mentor/investor connections, documents and notifications. It is not suitable for production or confidential data in its inspected state.

The critical defects are unauthenticated or client-controlled authorization, localStorage identity, admin self-registration, predictable seed credentials, public uploads, missing tenant boundaries, missing audit trail and missing MFA/SSO. Lint failed with 60 errors and 9 warnings. The repository has no LICENSE file; only the backend package declares ISC. Retain it only as a reference for a future secured GW-native incubation module.

### StockYard MVP

StockYard demonstrates a useful procurement-to-receiving-inspection-stock workflow: purchase orders, gate entry, goods receipts, acceptance/rejection, lots/serials, transfers, adjustments, approvals and audit records. Its 12 tests and build passed.

It is explicitly a browser/localStorage MVP with fixed demo credentials, no server, database, API, shared data, trusted authorization, central audit or backup. Do not use it as a production backend or authoritative procurement/stock ledger. Its license is MIT.

### HexProcure

HexProcure is a promising self-hosted, single-organization procure-to-pay component. It covers requisitions, approvals, budget reservation, purchase orders, receipts, 2/3-way invoice matching, attachments, analytics and outbox integrations. Sessions, machine tokens, RBAC, CSRF checks, rate limits and audit events are present.

It has no tenant/organization isolation, sourcing/RFQ/bidding, tax/payment/GL, contracts or enterprise IAM. Local PostgreSQL/Vitest/Playwright and QBO tests were not run. `npm ci` reported 18 vulnerabilities. Core is MIT; `ee/` has a separate draft commercial license. Use only as a bounded pilot component after remediation and validation.

### OpenBusinessERP

OpenBusinessERP is broad and strong in construction-oriented project controls, finance, procurement, contracts, resources, documents, communication and analytics. It exposes FastAPI modules, OpenAPI generation, SQLAlchemy/Alembic models, 402 migrations with one head, tenant indexes, audit logs and JWT/RBAC controls.

It is explicitly beta and construction-heavy. Tenant semantics are transitional: many `tenant_id` fields are nullable and the code describes an effective owner/company model. Education, laboratory lifecycle and institutional innovation/startup workflows are gaps or partials. It is AGPL-3.0-or-later. Hygiene, version-sync and migration-head checks passed, but full builds, tests, migrations and live APIs were not run.

## Security and maturity conclusion

No candidate can be accepted as production-ready solely from this source audit. The repeated unverified items are independent penetration testing, fresh vulnerability/SBOM review, SSO/MFA/SCIM behavior, tenant-boundary testing, backup/restore, performance/HA, accessibility, data residency, records retention, support/SLA and local accounting/procurement compliance.

The safe shortlist is role-based: choose one ERP/financial master, use OpenProject for project execution, use Leihs for equipment resources, evaluate OpenBusinessERP only as a beta alternative, and keep Inovex and StockYard out of production. HexProcure is a bounded component candidate, not a GW-wide master.

## Primary sources

- ERPNext: https://github.com/frappe/erpnext/blob/develop/license.txt and https://github.com/frappe/erpnext/commit/8e298358239521f7151f24938d3945a594ea7542
- OpenProject: https://github.com/opf/openproject/blob/dev/LICENSE and https://github.com/opf/openproject/commit/cd85fd9141360492de96478f0810f7d049fe516f
- Leihs: https://github.com/leihs/leihs/blob/master/LICENSE and https://github.com/leihs/leihs/commit/083814634b0bc4e6a2287f9f6ea81df17dbb7c8b
- Dolibarr: https://github.com/Dolibarr/dolibarr/blob/develop/COPYING and https://github.com/Dolibarr/dolibarr/commit/da3c037a7509d443c650bc4ee31911bbe52366d2
- Inovex: https://github.com/neshandrag/Inovex/blob/main/server/package.json and https://github.com/neshandrag/Inovex/commit/11bedfd9f075cf2bad31f2afb1d9550cd8b4835b
- StockYard: https://github.com/SDLC-corp/StockYard-MVP/blob/main/LICENSE and https://github.com/SDLC-corp/StockYard-MVP/commit/a46187cf50825dae908822270553321075920bbb
- HexProcure: https://github.com/maticijus/hexprocure/blob/8abcac3cca877daea32dac0b4cd142b8f492e085/LICENSE and https://github.com/maticijus/hexprocure/commit/8abcac3cca877daea32dac0b4cd142b8f492e085
- OpenBusinessERP: https://github.com/datadrivenconstruction/OpenBusinessERP/blob/main/LICENSE and https://github.com/datadrivenconstruction/OpenBusinessERP/tree/996b1fc27b40417d8739fdd4abca19400e680006
