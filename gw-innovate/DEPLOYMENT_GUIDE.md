# GW INNOVATE Deployment Guide

> **Operational documentation only.** This guide describes how an authorized institution can deploy GW INNOVATE. Creating this file, running CI, and merging PR #5 do **not** deploy a live production server, apply live Supabase migrations, send external notifications, or validate a physical Android device. Those actions remain explicit release and institutional responsibilities.

## 1. Release scope and status

The PR #5 feature branch contains the GW INNOVATE React web client, Expo Android client, Node.js API, PostgreSQL/Supabase-compatible persistence, and optional Upstash Redis coordination worker. The repository-defined workflows have been tested through GitHub Actions, including backend tests/typecheck/build/audit, web typecheck/build/audit, mobile checks/audit, fresh PostgreSQL migrations 001–013 with security assertions, and Android Expo prebuild/release APK compilation.

The system statuses below describe the implemented and tested repository scope. They do not claim that institution-specific policies, production infrastructure, external notification delivery, backup/restore, or physical-device runtime have been accepted or verified.

## 2. The 15 systems

| # | System | Status | Repository-defined scope |
|---:|---|---|---|
| 1 | Leadership & Governance | **Complete (tested)** | Governance decisions with `draft` → `active` → `archived` lifecycle; policy, approval, and escalation types; role-protected transitions; first-dean oversight aggregates and escalation views. Institution-specific approval chains and escalation ownership remain `[INSTITUTIONAL CONFIRMATION REQUIRED]`. |
| 2 | Project Accountability | **Complete (tested)** | Validated Innovation Ideas can become projects with assigned tasks and deadlines. Assignees submit evidence; supervisors verify it; verified tasks can be completed; completion is audited. |
| 3 | Finance & Administration | **Complete (tested)** | Budget request creation and approval/rejection, expenditure recording against approved budgets, optimistic version checks, role enforcement, audit events, and procurement budget-check integration. Financial thresholds and named approvers remain `[INSTITUTIONAL CONFIRMATION REQUIRED]`. |
| 4 | Procurement Management | **Complete (tested)** | Audited sequential 12-stage procurement lifecycle, evidence requirements, role gates, version checks, Finance budget approval dependency, verified-supplier award check, and Innovation Prototype Development handoff. Institutional thresholds and escalation rules remain `[INSTITUTIONAL CONFIRMATION REQUIRED]`. |
| 5 | Supplier & Market Intelligence | **Complete (tested)** | Supplier directory and verification, market-price tracking, verified-supplier quote lookup, and procurement-facing supplier intelligence. |
| 6 | Technology Department | **Complete (tested)** | Innovation Idea technology-review queue; authorized reviewers record `technically_feasible` or `needs_revision`; self-review is denied; feasibility gates Incubation and startup creation; actions are audited. The review rubric and assignment policy remain `[INSTITUTIONAL CONFIRMATION REQUIRED]`. |
| 7 | Innovation & Incubation | **Complete (tested)** | Typed domain intake, drafts, submission, lifecycle data, append-only history, authorized links, idea-to-project handoff, and technology-feasibility gating. Eligibility and lifecycle policy details remain `[INSTITUTIONAL CONFIRMATION REQUIRED]`. |
| 8 | Student & Teacher Network | **Complete (tested)** | Profiles with skills/department/expertise, student-to-teacher mentorship requests tied to Innovation Ideas, teacher decisions, mentor linkage, and audit evidence. |
| 9 | Research & Laboratories | **Complete (tested)** | Laboratory equipment inventory, date-range booking with overlap protection, equipment use, and testing records after use. |
| 10 | Project Resource Management | **Complete (tested)** | Project-owner material requests, supervisor approval, automatic Procurement Request linkage, status tracking, and role/self-approval protection. |
| 11 | Contracts & Partnerships | **Complete (tested)** | Contract and milestone records; draft → active → completed/terminated workflow; authorized create/read/status operations; completion requires verified milestones. Commercial rules remain `[INSTITUTIONAL CONFIRMATION REQUIRED]`. |
| 12 | Startup & Business Hub | **Complete (tested)** | PostgreSQL startup persistence, sequential `idea` → `validating` → `prototype` → `launched` lifecycle, eligible-Idea creation, founder ownership checks, support-request decisions, and audit evidence. Startup eligibility and support policy remain `[INSTITUTIONAL CONFIRMATION REQUIRED]`. |
| 13 | Industry & Opportunities | **Complete (tested)** | Opportunities with title/category/description/deadline/poster, student applications, sequential application decisions, audit evidence, and in-app alerts. Eligibility and cutoff policy remain `[INSTITUTIONAL CONFIRMATION REQUIRED]`. |
| 14 | Communication & Reporting | **Complete (tested)** | Persisted authenticated in-app notifications, institution-wide or department-targeted announcements, and authenticated project/procurement/startup reports. External email/push delivery is not claimed. |
| 15 | Analytics & Transparency | **Complete (tested)** | PostgreSQL-backed project, procurement, budget, and startup analytics; approved-budget monthly currency grouping; System Health counts for all 15 canonical slugs; no hard-coded dashboard values. Metric definitions and source/deduplication rules remain `[INSTITUTIONAL CONFIRMATION REQUIRED]`. |

## 3. Architecture

### Runtime components

- **React + Vite web client:** `gw-innovate/web`. It builds a static `dist/` directory and calls the API through `VITE_GW_API_BASE`.
- **Expo + React Native mobile client:** `gw-innovate/android-app`. It uses Expo SDK 58 and calls the institution-supplied API through the build-time `EXPO_PUBLIC_API_BASE_URL` value. Authentication tokens are stored through Expo SecureStore. The repository includes contract checks and an Android CI build; physical device/emulator behavior remains **UNVERIFIED**.
- **Node.js + TypeScript API:** `gw-innovate/backend`. Express 5 routes are compiled by TypeScript to `backend/dist`, and `node dist/server.js` starts the API. The API uses custom email/password authentication with scrypt password hashes and signed, expiring JWT bearer tokens. It does not use Supabase Auth.
- **PostgreSQL / Supabase:** PostgreSQL is the source of truth. A Supabase-hosted PostgreSQL database is supported through the backend’s `pg` connection pool. The web and mobile clients do not connect directly to Supabase and must never receive database credentials. Migrations are backend-controlled SQL migrations 001–013 with RLS and backend-only privilege assertions.
- **Upstash Redis:** The optional worker uses `@upstash/redis` for short-lived job locks and coordination. Durable records and job history remain in PostgreSQL. The worker polls scheduled jobs and processes notification/escalation/deadline-reminder records; actual external email/push delivery requires an institution-approved provider integration and is not included in this release claim.

### Request and data flow

1. A user signs in through the web or mobile client.
2. The client sends an HTTPS request with a bearer token to the Node API.
3. The API reloads the active user from PostgreSQL for authorization and writes domain records, audit events, and in-app notifications through the repository abstraction.
4. The optional worker claims scheduled jobs using PostgreSQL state plus an Upstash Redis lease, then records the result back in PostgreSQL.
5. Client-facing access is through the API only. Do not expose `DATABASE_URL`, database roles, JWT signing secrets, or Upstash tokens in browser/mobile bundles.

## 4. Environment variables

Store secrets in Render, Vercel, GitHub Actions, or another approved secret manager. Never commit a `.env` file or secret value.

### Backend API service

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL/Supabase connection string used by `pg.Pool`. Use a restricted server-side connection and an approved TLS configuration. |
| `GW_JWT_SECRET` | Yes | High-entropy secret used to sign and verify bearer tokens. Rotate through an approved incident/change process. |
| `PORT` | Platform-provided/optional | HTTP port. The service defaults to `4100` locally; Render should provide its assigned `PORT`. |
| `NODE_ENV` | Recommended | Set `production` for a deployed API. This prevents the development identity seeding path. |
| `GW_DEV_PASSWORD` | Local only | Optional local development password for the seeded development identity. Do not set or use this as a production credential. |

The API source does not define a CORS allowlist variable. Review the default CORS behavior in `backend/src/app.ts` and place the service behind approved network controls before production use.

### Worker service

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | Same PostgreSQL source of truth as the API, supplied only to the private worker service. |
| `UPSTASH_REDIS_REST_URL` | Yes for worker | Upstash Redis REST endpoint consumed by `Redis.fromEnv()`. |
| `UPSTASH_REDIS_REST_TOKEN` | Yes for worker | Upstash Redis REST token. Keep server-side only. |
| `GW_WORKER_ID` | Optional | Stable operator-assigned worker identifier; otherwise a UUID is generated. |
| `GW_WORKER_POLL_MS` | Optional | Poll interval in milliseconds; defaults to `5000`. |
| `GW_WORKER_LOCK_TTL_SECONDS` | Optional | Redis/database lease TTL in seconds; defaults to `120`. |

The worker should be a separate private/background service, not a second public HTTP service. Run only one or more intentionally coordinated worker instances after reviewing retry and escalation ownership.

### Web build

| Variable | Required | Purpose |
|---|---|---|
| `VITE_GW_API_BASE` | Yes | HTTPS base URL of the deployed API, without a trailing slash. It is embedded into the Vite build. |

Do not put `DATABASE_URL`, `GW_JWT_SECRET`, or Upstash credentials in Vercel variables exposed to the client build.

### Mobile build/runtime

| Variable | Required | Purpose |
|---|---|---|
| `EXPO_PUBLIC_API_BASE_URL` | Recommended for a fixed build | HTTPS API base URL embedded by Expo for the Android build. |
| Institution-supplied API URL | Runtime-supported | The app supports an institution-supplied API origin; validate the final URL and certificate path before distribution. |

Run `npx expo config --type public` in `gw-innovate/android-app` to inspect the resolved public configuration. Public Expo variables are not secrets.

## 5. Database migration and Supabase procedure

No live migration is performed by this repository release. An authorized database operator should use the institution’s approved change process:

1. Provision a PostgreSQL/Supabase project and a server-side connection role appropriate for the backend. Do not use client/browser credentials for migrations or the API.
2. Review every SQL file in `gw-innovate/db/`, in numeric order from `001` through `013`, and record the target database, owner, rollback/restore plan, maintenance window, and approver.
3. Take an approved backup or snapshot before applying changes. Backup/restore ownership and successful isolated restoration are currently **UNVERIFIED**.
4. Apply migrations through the approved controlled channel, such as a reviewed Supabase migration workflow or restricted `psql` session. Never run migrations from the public web or mobile client.
5. Verify that all required tables exist, RLS is enabled, client roles have no unintended table privileges, and the backend role can perform the expected operations.
6. Configure `DATABASE_URL` only in the backend and worker secret stores, then run the API smoke test and authenticated role checks.
7. Record migration versions, operator, timestamp, verification output, and rollback/restore evidence.

The CI migration job applies migrations 001–013 to a fresh PostgreSQL 16 service and asserts required tables, RLS, revoked client privileges, workflow columns, the startup foreign key, and analytics behavior. That CI evidence is not a substitute for live Supabase migration approval.

## 6. Backend deployment example: Render

The following is an example procedure, not an execution record.

### Public API service

1. Create a Render Web Service from the repository and select the feature branch or the merged `main` revision approved by the institution.
2. Set **Root Directory** to `gw-innovate/backend`.
3. Use Node.js with the repository’s lockfile. Set **Install Command** to `npm ci`.
4. Set **Build Command** to `npm run build`.
5. Set **Start Command** to `node dist/server.js`.
6. Add the backend environment variables from the table above, at minimum `DATABASE_URL`, `GW_JWT_SECRET`, and `NODE_ENV=production`. Let Render provide `PORT`.
7. Attach the approved PostgreSQL/Supabase connection and confirm the service can reach it over TLS/private networking as required.
8. Configure a health check path of `/health`. A successful response is JSON with `status: "ready"`, `persistence: "postgresql"`, and service metadata.
9. Deploy only after migration approval, institutional checklist completion, secret review, and an approved rollback plan.
10. Smoke-test `GET https://<api-host>/health`, then sign in with a non-development institutional account and verify authorization, audit visibility, and notification reads.

### Optional private worker service

1. Create a separate Render Background Worker using the same revision and root directory `gw-innovate/backend`.
2. Use `npm ci` as the install command, `npm run build` as the build command, and `node dist/worker.js` as the start command.
3. Add `DATABASE_URL`, `UPSTASH_REDIS_REST_URL`, and `UPSTASH_REDIS_REST_TOKEN`; add worker tuning variables only after operational review.
4. Keep the worker private. Confirm Redis lock acquisition, PostgreSQL job state transitions, retry behavior, and job history in a non-production environment before enabling production schedules.
5. Do not treat the current worker as an external email/push provider. Notification delivery outside the in-app channel remains **UNVERIFIED**.

## 7. Frontend deployment example: Vercel

1. Import the repository into Vercel and select the approved branch/revision.
2. Set **Root Directory** to `gw-innovate/web`.
3. Use `npm ci` as the install command.
4. Use `npm run build` as the build command.
5. Set **Output Directory** to `dist`.
6. Set `VITE_GW_API_BASE` to the HTTPS URL of the approved backend service, without a trailing slash.
7. Deploy a preview first and verify browser requests reach the API, login works, protected routes reject missing/expired bearer tokens, and the API’s CORS/network policy is appropriate for the Vercel origin.
8. Promote to the institution’s production domain only after the institutional checklist and rollback decision are complete.

Vite variables are build-time public values. Do not store database connection strings, JWT signing secrets, Upstash credentials, or privileged service-role tokens in Vercel client-visible variables.

## 8. Mobile build and distribution procedure

The repository’s CI workflow performs the following checks using Node.js 22, Java 17, Expo prebuild, Android SDK platform/build tools, and Gradle:

1. In `gw-innovate/android-app`, run `npm ci`.
2. Set the approved `EXPO_PUBLIC_API_BASE_URL` for the build, or use the institution-supplied API URL path supported by the app.
3. Run `npx tsc --noEmit`, `npx expo lint`, `npx expo config --type public`, and `npm test`.
4. Generate the native project with `npx expo prebuild --platform android --non-interactive`.
5. Compile the release artifact with `./gradlew --no-daemon assembleRelease` from the generated `android/` directory.
6. Sign, distribute, and install the APK only through the institution’s approved Android signing and distribution process.

GitHub Actions uploads the compiled APK as a workflow artifact for the tested commit. CI compilation is **Complete (tested)**; installation, certificate validation, network behavior, login, notifications, and end-to-end use on a physical Android device or emulator are **UNVERIFIED**.

## 9. Institutional checklist

Every item below requires an explicit institution-owned decision where the repository does not define a value. Keep the marker `[INSTITUTIONAL CONFIRMATION REQUIRED]` in change records until the decision is documented.

### Governance and authority

- [ ] `[INSTITUTIONAL CONFIRMATION REQUIRED]` Approve the governance decision types, approval chains, authorized roles, delegation rules, and archive policy.
- [ ] `[INSTITUTIONAL CONFIRMATION REQUIRED]` Name escalation owners, response timers, overdue behavior, and escalation notification recipients.
- [ ] `[INSTITUTIONAL CONFIRMATION REQUIRED]` Approve the Technology Department review rubric, reviewer assignment rules, conflict/self-review handling, and decision evidence requirements.
- [ ] `[INSTITUTIONAL CONFIRMATION REQUIRED]` Define named approvers, role membership, department roster ownership, and joiner/mover/leaver procedures.

### Finance, procurement, and commercial policy

- [ ] `[INSTITUTIONAL CONFIRMATION REQUIRED]` Define budget categories, currencies, approval thresholds, expenditure controls, and Finance ownership.
- [ ] `[INSTITUTIONAL CONFIRMATION REQUIRED]` Confirm procurement stages, evidence requirements, supplier evaluation rules, award authority, and threshold-based review.
- [ ] `[INSTITUTIONAL CONFIRMATION REQUIRED]` Confirm startup eligibility, support types, funding rules, commercial agreement rules, and partnership approval requirements.
- [ ] `[INSTITUTIONAL CONFIRMATION REQUIRED]` Confirm opportunity eligibility, application closing/cutoff behavior, and any additional review steps.

### People, notifications, and records

- [ ] `[INSTITUTIONAL CONFIRMATION REQUIRED]` Confirm department names and authoritative roster source.
- [ ] `[INSTITUTIONAL CONFIRMATION REQUIRED]` Approve notification categories, retention period, delivery channels, recipient rules, and whether email/push providers may be connected.
- [ ] `[INSTITUTIONAL CONFIRMATION REQUIRED]` Approve audit-log access, report audience, analytics definitions, source-table mapping, and deduplication rules.
- [ ] `[INSTITUTIONAL CONFIRMATION REQUIRED]` Assign backup/restore ownership, retention objectives, recovery point/recovery time objectives, restore-test cadence, and incident escalation.

### Infrastructure and release

- [ ] Approve the PostgreSQL/Supabase project, connection role, RLS/grant review, migration operator, and change window.
- [ ] Approve Render/Vercel/GitHub ownership, secret rotation, domain/TLS configuration, monitoring, alerting, and rollback process.
- [ ] `[INSTITUTIONAL CONFIRMATION REQUIRED]` Approve Android signing, device-management/distribution method, supported OS/device matrix, and mobile support ownership.
- [ ] Record a successful non-production deployment validation before any production release decision.

## 10. Explicit UNVERIFIED items

The following are intentionally **UNVERIFIED** and must not be represented as production evidence:

- Android physical-device and emulator installation, login, networking, token storage, notification behavior, and runtime compatibility.
- External email, push, SMS, or other notification-provider delivery. Current notification behavior is in-app/API and worker coordination only.
- Backup creation, isolated restore, recovery timing, and ownership. The repository does not claim a successful backup/restore exercise.
- Live production deployment validation, production domain/TLS validation, production monitoring, and rollback execution. This guide does not perform a deployment.
- Live Supabase migration, live Supabase data verification, and production privilege review. CI uses fresh PostgreSQL; no live Supabase credentials are required or used by this documentation change.
- Institution-specific approval chains, escalation ownership/timers, technology-review criteria/assignment, procurement and budget thresholds, startup policies, opportunity eligibility, department roster, notification retention/delivery, and analytics definitions until confirmed by the institution.

## 11. CI and release verification

For PR #5, the required GitHub Actions checks are:

1. **Backend tests, typecheck, build, and audit** — `npm ci`, `npm test`, `npm run typecheck`, `npm run build`, and high-severity audit.
2. **Web typecheck, build, and audit** — `npm ci`, `npm run typecheck`, `npm run build`, and high-severity audit.
3. **Mobile TypeScript, lint, Expo config, and audit** — TypeScript, Expo lint, public config, contract tests, and high-severity audit.
4. **Fresh PostgreSQL migrations and security assertions** — migrations 001–013, RLS/grant checks, foreign-key/workflow assertions, and authenticated analytics integration.
5. **Prebuild and compile release APK** — Expo Android prebuild, release Gradle compilation, APK existence check, and artifact upload.

Before merging or releasing, inspect every job result for the exact guide commit. A green CI run confirms repository checks; it does not convert the **UNVERIFIED** items above into tested evidence.

## 12. Local documentation checks

From the repository root:

```bash
git diff --check
```

For the implementation areas:

```bash
cd gw-innovate/backend
npm ci
npm run typecheck
npm run build
npm test

cd ../web
npm ci
npm run typecheck
npm run build

cd ../android-app
npm ci
npm run typecheck
npm run lint
npx expo config --type public
npm test
```

These commands are verification examples. They do not supply live credentials, run live migrations, deploy services, or prove device behavior.
