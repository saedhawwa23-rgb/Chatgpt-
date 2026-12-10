# Phase B storage and delivery decision

Date: 2026-12-07. Scope: the cross-system shared-record identifiers and handoff metadata in Phase B.

## Decision

Use the existing Supabase PostgreSQL database and the existing trusted backend repository/transaction boundary for shared-record metadata, handoff rows, audit rows, and in-app notification rows. This follows the master brief's instruction to preserve the Supabase PostgreSQL architecture and existing audit history. Migration `db/015_shared_record_model.sql` adds tables to that existing database; it does not provision a new database, storage product, file bucket, worker, or notification provider. All shared-record and handoff access is through the authenticated backend; PostgreSQL RLS is enabled and direct `PUBLIC`, `anon`, `authenticated`, and `service_role` table grants are revoked.

Atomicity requirement: handoff row, audit row, and any action-required notification are written within the existing repository transaction. A failed audit or required notification must roll back the handoff; local failure-injection tests cover the in-memory repository, and fresh-PostgreSQL CI covers migration/security assertions.

## Explicitly out of scope

- New object/blob storage, external storage services, or storage buckets: **Not started**.
- Malware scanning or file-safety service: **Not started**.
- New voice/video recording or processing service: **Not started**.
- New real-time messaging/delivery service or external email/push provider: **Not started**.

Those capabilities require a separate documented decision before implementation. Existing in-app notification records are not evidence of external delivery. No new service is introduced in Phase B.

## Institutional boundaries

Department names/rosters, authoritative owner reassignment, handoff policy, action-required criteria, and retention periods remain `[INSTITUTIONAL CONFIRMATION REQUIRED]`. Phase B does not invent these rules: record creation assigns ownership to the authenticated creator, handoff action-required is an explicit request value, and target-owner notification occurs only for that action-required handoff. The API authorizes system access and owner/admin metadata edits server-side.
