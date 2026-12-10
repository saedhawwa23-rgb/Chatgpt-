# Phase J report — PostgreSQL end-to-end verification

## Scope

Phase J adds a CI-executed PostgreSQL scenario covering the integrated idea-to-commercialization journey. The test uses a fresh PostgreSQL database created by GitHub Actions, applies migrations 001–019, creates synthetic role actors, drives the authenticated API, and closes the pool after the run. Because domain evidence is append-only, the test intentionally does not issue destructive cleanup against the evidence rows; the disposable PostgreSQL service is removed by CI after the job. It does not use live Supabase data or external notification delivery.

The scenario covers:

1. Student idea submission with a PDF attachment.
2. Upload rejection for an invalid extension, quarantine of accepted idea files, download blocking before release policy approval, and same-key upload retry idempotency.
3. Teacher technical review requesting revision, student feedback notification, student revision/resubmission, and stale-version rejection.
4. Reviewer assignment authorization and denial for an unassigned teacher.
5. Technical approval and project creation.
6. Student mentorship request, teacher-only acceptance, and notifications.
7. Project-team group conversation with persisted student and teacher messages.
8. Project material requirements, leadership approval, and procurement handoff.
9. Department request creation, duplicate rejection, leadership corrective-action request/resolution, and audit evidence.
10. Finance approval gating and all twelve sequential procurement stages.
11. Procurement delay details, overdue visibility, configurable escalation, notification creation, idempotent escalation retry, and audited resolution.
12. First Dean, Second Leader, and Third Dean dashboard visibility with student denial.
13. Startup lifecycle progression through prototype and commercialization, terminal-state protection, and analytics persistence.
14. Audit-event assertions for the state changes and notification assertions for the connected handoffs.
15. A real API process restart followed by persistence checks against PostgreSQL.

The test also uses distinct authorization keys for same-role actors (`teacher`, `teacher-other`, and `student-other`). This prevents one actor's token from overwriting another actor's token in the test fixture and makes ownership and unauthorized-access assertions meaningful.

## Verification

Local checks completed successfully after the test corrections:

- Backend: `npm test` **95/95**, `npm run typecheck`, `npm run build`, and `npm audit --audit-level=high` passed.
- Web: `npm run typecheck`, `npm run build`, and `npm audit --audit-level=high` passed.
- Expo Android: TypeScript, Expo lint, public config, and mobile contract tests **14/14** passed. The high-severity audit gate passed; Expo still reports low-severity tooling findings related to its SDK dependency tree.
- `git diff --check` passed before the documentation-only changes.
- Local PostgreSQL E2E execution is **UNVERIFIED** because this sandbox has no PostgreSQL client/server or container runtime. The CI job is the authoritative PostgreSQL execution environment.

The first CI run for the Phase J implementation, [run 48366912345](https://github.com/saedhawwa23-rgb/Chatgpt-/actions/runs/48366912345), correctly started the fresh PostgreSQL job but failed during synthetic cleanup because the test attempted to delete `gw_person` rows before `gw_person_role` rows. Later runs exposed same-role fixture identity collisions, concealment-status expectations, canonical procurement/Finance key handling, stale procurement version use, and the append-only evidence guard; each was corrected without weakening production authorization or audit invariants. The Phase J E2E now preserves append-only evidence until the disposable CI database is discarded. The CI command runs the independent analytics fixture first and the append-only Phase J scenario second, preventing the E2E evidence from changing analytics fixture counts.

Final verification passed for commit `f361380c859db5f47e9cedf9e359749f080446a5` in [GitHub Actions run 48390137828](https://github.com/saedhawwa23-rgb/Chatgpt-/actions/runs/48390137828). All four jobs passed: backend tests/typecheck/build/audit, web typecheck/build/audit, mobile TypeScript/lint/Expo config/contracts/audit, and fresh PostgreSQL migrations/security plus the PostgreSQL E2E and analytics integrations.

## Institutional boundaries

- Attachment malware scanning, quarantine release authority, retention, and external file delivery remain **[INSTITUTIONAL CONFIRMATION REQUIRED]**. The test verifies quarantine and fail-closed download behavior only.
- Official role assignments, department ownership, approval authority, Finance thresholds, procurement policy, escalation timers and recipients, notification retention, and external email/push delivery remain **[INSTITUTIONAL CONFIRMATION REQUIRED]**.
- Prototype, commercialization, startup eligibility, technical-review criteria, and analytics definitions are repository-defined test fixtures, not institutional policy decisions; production values require **[INSTITUTIONAL CONFIRMATION REQUIRED]**.
- The scenario proves persistence after an API process restart, not backup/restore, live Supabase migration, production deployment, Android device runtime, or external service delivery.

No merge, deployment, or live Supabase change was performed.
